import { useCallback, useEffect, useState } from 'react';
import { useProactiveSpeak } from '@/context/proactive-speak-context';

interface UseAgentSettingsProps {
  onSave?: (callback: () => void) => () => void;
  onCancel?: (callback: () => void) => () => void;
}

export function useAgentSettings({ onSave, onCancel }: UseAgentSettingsProps = {}) {
  const { settings: persistedSettings, updateSettings } = useProactiveSpeak();

  const [tempSettings, setTempSettings] = useState({ ...persistedSettings });
  const change = (patch: Partial<typeof persistedSettings>) =>
    setTempSettings((prev) => ({ ...prev, ...patch }));

  const [originalSettings, setOriginalSettings] = useState({
    ...persistedSettings,
  });

  useEffect(() => {
    if (persistedSettings) {
      setOriginalSettings(persistedSettings);
      setTempSettings(persistedSettings);
    }
  }, [persistedSettings]);

  const handleAllowProactiveSpeakChange = useCallback((checked: boolean) => {
    setTempSettings((prev) => ({
      ...prev,
      allowProactiveSpeak: checked,
    }));
  }, []);

  const handleIdleSecondsChange = useCallback((value: number) => {
    setTempSettings((prev) => ({
      ...prev,
      idleSecondsToSpeak: value,
    }));
  }, []);

  const handleAllowButtonTriggerChange = useCallback((checked: boolean) => {
    setTempSettings((prev) => ({
      ...prev,
      allowButtonTrigger: checked,
    }));
  }, []);

  const handleSave = useCallback(() => {
    const next = {
      ...tempSettings,
      idleSecondsToSpeak: Math.min(
        86400,
        Math.max(30, Math.round(tempSettings.idleSecondsToSpeak) || 1800),
      ),
      dailyCallLimit: Math.min(24, Math.max(1, Math.round(tempSettings.dailyCallLimit) || 6)),
      dailyLimit: Math.min(8, Math.max(1, Math.round(tempSettings.dailyLimit) || 3)),
      cooldownMinutes: Math.min(240, Math.max(10, Math.round(tempSettings.cooldownMinutes) || 30)),
      dailyTime: tempSettings.dailyTime || '09:00',
    };
    updateSettings(next);
    setOriginalSettings(next);
  }, [updateSettings, tempSettings]);

  const handleCancel = useCallback(() => {
    setTempSettings(originalSettings);
    updateSettings(originalSettings);
  }, [originalSettings, updateSettings]);

  useEffect(() => {
    if (!onSave || !onCancel) return;

    const cleanupSave = onSave(handleSave);
    const cleanupCancel = onCancel(handleCancel);

    return () => {
      cleanupSave?.();
      cleanupCancel?.();
    };
  }, [onSave, onCancel, handleSave, handleCancel]);

  return {
    settings: tempSettings,
    change,
    handleAllowProactiveSpeakChange,
    handleIdleSecondsChange,
    handleAllowButtonTriggerChange,
  };
}
