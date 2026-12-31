/**
 * Aura Windows Mini 右键弹窗入口（薄包装）：
 * 阶段1起统一复用共享的协议、菜单数据源与 MiniMenuPopupView 渲染组件；
 * 保留此文件名作为 Aura 动态 import 入口，同时维持 Aura 构建特征 AuraMiniPopupView。
 */
export { default } from '../../components/miniPopup/MiniMenuPopupView'
