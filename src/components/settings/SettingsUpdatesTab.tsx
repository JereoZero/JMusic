import type { SettingsAboutSectionProps } from './SettingsAboutSection'
import {
  SettingsDataProtectionCard,
  SettingsSoftwareUpdateCard,
  SettingsVersionHistoryCard,
} from './SettingsAboutSection'

export type SettingsUpdatesTabProps = Pick<
  SettingsAboutSectionProps,
  | 'primaryColor'
  | 'language'
  | 'updateInfo'
  | 'isChecking'
  | 'updateError'
  | 'checkUpdate'
  | 'dataStatus'
  | 'latestDataBackup'
  | 'dataBackupBusy'
  | 'dataFolderBusy'
  | 'handleBackupDatabaseNow'
  | 'handleOpenBackupFolder'
>

export default function SettingsUpdatesTab(props: SettingsUpdatesTabProps) {
  return (
    <>
      <SettingsSoftwareUpdateCard
        primaryColor={props.primaryColor}
        updateInfo={props.updateInfo}
        isChecking={props.isChecking}
        updateError={props.updateError}
        checkUpdate={props.checkUpdate}
      />
      <SettingsDataProtectionCard
        language={props.language}
        dataStatus={props.dataStatus}
        latestDataBackup={props.latestDataBackup}
        dataBackupBusy={props.dataBackupBusy}
        dataFolderBusy={props.dataFolderBusy}
        handleBackupDatabaseNow={props.handleBackupDatabaseNow}
        handleOpenBackupFolder={props.handleOpenBackupFolder}
      />
      <SettingsVersionHistoryCard primaryColor={props.primaryColor} language={props.language} />
    </>
  )
}
