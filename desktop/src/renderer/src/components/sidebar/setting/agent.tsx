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
            label="每日问候送达上限（1–8 次）"
            value={settings.dailyLimit}
            min={1}
            max={8}
            onChange={(value) => change({ dailyLimit: Number(value) })}
          />
          <NumberField
            label="每日问候模型调用上限（1–24 次）"
            value={settings.dailyCallLimit}
            min={1}
            max={24}
            onChange={(value) => change({ dailyCallLimit: Number(value) })}
          />
          <SwitchField
            label="根据回应和停止朗读情况放慢节奏、缩短问候"
            checked={settings.adaptive}
            onChange={(value) => change({ adaptive: value })}
          />
          <NumberField
            label="最短间隔（10–240 分钟）"
            value={settings.cooldownMinutes}
            min={10}
            max={240}
            step={5}
            onChange={(value) => change({ cooldownMinutes: Number(value) })}
          />
          <SwitchField
            label="也向成员和访客问候（仅公共话题）"
            checked={settings.allowOthers}
            onChange={(value) => change({ allowOthers: value })}
          />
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
            起止相同表示不限时。仅在桌宠可见、没有对话或语音活动时尝试。
            定时问候可在当日一小时内补发。没回应时当天不再发起空闲问候。
            所有说话人共用上限。生成失败、选择安静和重试均计入调用，播完或静音显示才计入送达。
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
