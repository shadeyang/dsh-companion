/* eslint-disable import/no-extraneous-dependencies */
import { Stack, Text, Input, Flex } from '@chakra-ui/react';
import { useTranslation } from 'react-i18next';
import { settingStyles } from './setting-styles';
import { useAgentSettings } from '@/hooks/sidebar/setting/use-agent-settings';
import { SwitchField, NumberField } from './common';

interface AgentProps {
  onSave?: (callback: () => void) => () => void;
  onCancel?: (callback: () => void) => () => void;
}

function Agent({ onSave, onCancel }: AgentProps): JSX.Element {
  const { t } = useTranslation();
  const {
    settings,
    change,
    handleAllowProactiveSpeakChange,
    handleIdleSecondsChange,
    handleAllowButtonTriggerChange,
  } = useAgentSettings({ onSave, onCancel });

  return (
    <Stack {...settingStyles.common.container}>
      <SwitchField
        label={t('settings.agent.allowProactiveSpeak')}
        checked={settings.allowProactiveSpeak}
        onChange={handleAllowProactiveSpeakChange}
      />

      {settings.allowProactiveSpeak && (
        <>
          <Text fontSize="sm">主动问候使用当前对话模型，可能产生费用。</Text>
          <SwitchField
            label="空闲时问候"
            checked={settings.onIdle}
            onChange={(value) => change({ onIdle: value })}
          />
          {settings.onIdle && (
            <NumberField
              label="空闲秒数（至少 30 秒）"
              value={settings.idleSecondsToSpeak}
              onChange={(value) => handleIdleSecondsChange(Number(value))}
              min={30}
              max={86400}
              step={30}
            />
          )}
          <SwitchField
            label="每天定时问候"
            checked={settings.daily}
            onChange={(value) => change({ daily: value })}
          />
          {settings.daily && (
            <Flex align="center" gap="3">
              <Text>本机时间</Text>
              <Input
                width="150px"
                type="time"
                value={settings.dailyTime}
                onChange={(e) => change({ dailyTime: e.target.value })}
              />
            </Flex>
          )}
          <NumberField
            label="免打扰开始时间（小时）"
            value={settings.quietStart}
            min={0}
            max={23}
            onChange={(value) =>
              change({ quietStart: Math.max(0, Math.min(23, Math.floor(Number(value) || 0))) })
            }
          />
          <NumberField
            label="免打扰结束时间（小时）"
            value={settings.quietEnd}
            min={0}
            max={23}
            onChange={(value) =>
              change({ quietEnd: Math.max(0, Math.min(23, Math.floor(Number(value) || 0))) })
            }
          />
          <Text fontSize="sm">
            起止相同表示不限时。仅在桌宠可见、空闲且语音输入关闭时问候。每天最多 3 次，至少间隔 30
            分钟。没有回应时不重复空闲问候。
          </Text>
        </>
      )}

      <SwitchField
        label={t('settings.agent.allowButtonTrigger')}
        checked={settings.allowButtonTrigger}
        onChange={handleAllowButtonTriggerChange}
      />
    </Stack>
  );
}

export default Agent;
