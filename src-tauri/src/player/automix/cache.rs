//! AutoMix 分析缓存：带失败负缓存、同键单飞与并发额度限制的 LRU 缓存。

use std::collections::{HashMap, VecDeque};
use std::future::Future;
use std::sync::{Arc, Mutex as StdMutex};

use tokio::sync::{Mutex, Semaphore};

/// 小型 LRU 缓存：读命中会移到队尾，写入超限时淘汰队首（最久未使用）。
pub(crate) struct BoundedCache<V> {
    entries: HashMap<String, V>,
    order: VecDeque<String>,
    cap: usize,
}

impl<V: Clone> BoundedCache<V> {
    pub(crate) fn new(cap: usize) -> Self {
        Self {
            entries: HashMap::new(),
            order: VecDeque::new(),
            cap: cap.max(1),
        }
    }

    pub(crate) fn touch(&mut self, key: &str) {
        if let Some(pos) = self.order.iter().position(|existing| existing == key) {
            if let Some(existing) = self.order.remove(pos) {
                self.order.push_back(existing);
            }
        }
    }

    pub(crate) fn get(&mut self, key: &str) -> Option<V> {
        let value = self.entries.get(key)?.clone();
        self.touch(key);
        Some(value)
    }

    pub(crate) fn contains(&self, key: &str) -> bool {
        self.entries.contains_key(key)
    }

    pub(crate) fn insert(&mut self, key: String, value: V) {
        if self.entries.contains_key(&key) {
            self.touch(&key);
        } else {
            if self.entries.len() >= self.cap {
                if let Some(oldest) = self.order.pop_front() {
                    self.entries.remove(&oldest);
                }
            }
            self.order.push_back(key.clone());
        }
        self.entries.insert(key, value);
    }
}

/// 带 LRU、失败负缓存与同键请求合并的异步分析缓存：
/// - 同键并发请求只有一个真正执行分析，其余等待后直接读缓存；
/// - 失败结果也缓存为 None，避免同一曲目反复触发解码报错；
/// - 通过共享 Semaphore 限制全部分析任务的并发数。
pub(crate) struct CachedAnalysis<V> {
    entries: Mutex<BoundedCache<Option<V>>>,
    inflight: StdMutex<HashMap<String, Arc<Mutex<()>>>>,
}

/// 离开单飞区时移除同键在途标记；用同步锁保证早退/取消路径也能清理。
pub(crate) struct InflightCleanup<'a> {
    inflight: &'a StdMutex<HashMap<String, Arc<Mutex<()>>>>,
    key: &'a str,
    gate: &'a Arc<Mutex<()>>,
}

impl Drop for InflightCleanup<'_> {
    fn drop(&mut self) {
        let mut inflight = self.inflight.lock().unwrap_or_else(|e| e.into_inner());
        if inflight
            .get(self.key)
            .is_some_and(|existing| Arc::ptr_eq(existing, self.gate))
        {
            inflight.remove(self.key);
        }
    }
}

impl<V: Clone> CachedAnalysis<V> {
    pub(crate) fn new(cap: usize) -> Self {
        Self {
            entries: Mutex::new(BoundedCache::new(cap)),
            inflight: StdMutex::new(HashMap::new()),
        }
    }

    pub(crate) async fn contains(&self, key: &str) -> bool {
        self.entries.lock().await.contains(key)
    }

    /// 只读缓存命中（未命中或仍在分析时返回 None，不触发加载）。
    pub(crate) async fn peek(&self, key: &str) -> Option<Option<V>> {
        self.entries.lock().await.get(key)
    }

    pub(crate) async fn get_or_load<F, Fut, C>(
        &self,
        key: &str,
        permits: &Semaphore,
        is_current: C,
        load: F,
    ) -> Option<V>
    where
        F: FnOnce(String) -> Fut,
        Fut: Future<Output = Option<V>>,
        C: Fn() -> bool,
    {
        if key.is_empty() {
            return None;
        }
        if let Some(cached) = self.entries.lock().await.get(key) {
            return cached;
        }
        // 单飞：同键请求共用一把异步锁，后到者拿锁后先复查缓存，避免重复解码同一文件。
        let gate = {
            let mut inflight = self.inflight.lock().unwrap_or_else(|e| e.into_inner());
            inflight
                .entry(key.to_string())
                .or_insert_with(|| Arc::new(Mutex::new(())))
                .clone()
        };
        let _cleanup = InflightCleanup {
            inflight: &self.inflight,
            key,
            gate: &gate,
        };
        let gate_guard = gate.lock().await;
        if let Some(cached) = self.entries.lock().await.get(key) {
            return cached;
        }
        // 预取批次已过期（切歌/切档位）时直接放弃：不占用并发额度，也不写入负缓存。
        if !is_current() {
            return None;
        }
        let _permit = permits.acquire().await.ok()?;
        if !is_current() {
            return None;
        }
        let value = load(key.to_string()).await;
        self.entries
            .lock()
            .await
            .insert(key.to_string(), value.clone());
        drop(gate_guard);
        value
    }
}
