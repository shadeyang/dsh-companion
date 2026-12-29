import type { PlaybackProgress } from '@/utils/spoken-turn';
/* eslint-disable func-names */
/* eslint-disable no-underscore-dangle */
/* eslint-disable @typescript-eslint/ban-ts-comment */
import { useRef, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useAiState } from '@/context/ai-state-context';
import { useSubtitle } from '@/context/subtitle-context';
import { useChatHistory } from '@/context/chat-history-context';
import { audioTaskQueue } from '@/utils/task-queue';
import { presence } from '@/utils/live2d-presence';
import { ExpressionPacer } from '@/utils/expression-pacer';
import { audioManager, type AudioFeed } from '@/utils/audio-manager';
import { showBubbleToast } from '@/components/ui/bubble-toast';
import { useWebSocket } from '@/context/websocket-context';
import type { Actions, DisplayText } from '@/services/websocket-service';
import { useLive2DExpression } from '@/hooks/canvas/use-live2d-expression';
import * as LAppDefine from '../../../WebSDK/src/lappdefine';

export interface PerformanceTarget {
  model: any;
  interaction?: import('@/utils/live2d-interaction').Interaction;
}
interface AudioTaskOptions {
  target?: PerformanceTarget;
  streamId?: string;
  part?: number;
  alreadyDisplayed?: boolean;
  progress?: PlaybackProgress;
  onPlayback?: (ok: boolean) => void;
  captionMs?: number;
  feed?: AudioFeed;
  speed?: number;
  audioBase64: string;
  volumes: number[];
  sliceLength: number;
  displayText?: DisplayText | null;
  expressions?: string[] | number[] | null;
  expressionCues?: Actions['expression_cues'];
  motions?: string[] | null;
  motionCues?: Actions['motion_cues'];
  speaker_uid?: string;
  forwarded?: boolean;
}

/**
 * Custom hook for handling audio playback tasks with Live2D lip sync
 */
export const useAudioTask = () => {
  const { t } = useTranslation();
  const { aiState } = useAiState();
  const { setSubtitleText } = useSubtitle();
  const { appendResponse, appendAIMessage } = useChatHistory();
  const { sendMessage } = useWebSocket();
  const { setExpression } = useLive2DExpression();
  const pacing = useRef(new ExpressionPacer());

  // State refs to avoid stale closures
  const stateRef = useRef({
    aiState,
    setSubtitleText,
    appendResponse,
    appendAIMessage,
  });

  // Note: currentAudioRef and currentModelRef are now managed by the global audioManager

  stateRef.current = {
    aiState,
    setSubtitleText,
    appendResponse,
    appendAIMessage,
  };

  /**
   * Stop current audio playback and lip sync (delegates to global audioManager)
   */
  const stopCurrentAudioAndLipSync = useCallback(() => {
    audioManager.stopCurrentAudioAndLipSync();
  }, []);

  /**
   * Handle audio playback with Live2D lip sync
   */
  const handleAudioPlayback = (options: AudioTaskOptions): Promise<void> =>
    new Promise((resolve) => {
      const {
        aiState: currentAiState,
        setSubtitleText: updateSubtitle,
        appendResponse: appendText,
        appendAIMessage: appendAI,
      } = stateRef.current;

      // Skip if already interrupted
      if (currentAiState === 'interrupted') {
        console.warn('Audio playback blocked by interruption state.');
        resolve();
        return;
      }

      const { audioBase64, displayText, expressions, motions, forwarded } = options;

      // Store the transcript immediately. Live subtitles use the device clock.
      if (displayText?.text) {
        appendText(displayText.text);
        if (!options.alreadyDisplayed) {
          appendAI(
            displayText.text,
            displayText.name,
            displayText.avatar,
            options.streamId,
            options.part,
          );
        }
        if (!options.progress && (audioBase64 || options.streamId) && displayText.text.trim()) {
          updateSubtitle(displayText.text);
        }
      }

      const model = (window as any).getLive2DManager?.()?.getModel(0);
      const adapter = (window as any).getLAppAdapter?.();
      const currentModel = () => model && (!options.target || options.target.model === model)
        && model === (window as any).getLive2DManager?.()?.getModel(0);
      const advance = (candidate?: number | string, timed = false, paired = false) => {
        if (!adapter || !currentModel()) return;
        const expression = pacing.current.update(options.streamId, performance.now(), candidate, timed, paired);
        if (expression !== undefined)
          setExpression(expression, adapter, 'Speech expression: ' + expression);
      };
      const playMotion = (group?: string) => {
        if (!group || !currentModel()) return;
        if (options.target?.interaction) {
          model.feedback.reply(model, options.target.interaction, group, presence.generation);
          return;
        }
        try {
          if ((model._modelSetting?.getMotionCount?.(group) || 0) <= 0) return;
          model.startRandomMotion(group, LAppDefine.PriorityForce);
        } catch (error) {
          console.warn('Motion playback failed', error);
        }
      };
      const applyExpression = () => advance(expressions?.at(-1), false, !!motions?.length);
      const applyMotion = () => playMotion(motions?.at(-1));
      const cues = options.expressionCues || [];
      const motionCueList = options.motionCues || [];
      let cue = 0;
      let motionCue = 0;
      let pendingMotion: string | undefined;
      const progress = (ratio: number, preview = ratio, silent = false) => {
        // Follow audible speech, independent of the subtitle preview. The audio
        // manager stops these callbacks on interruption or stream replacement.
        if (!silent) {
          let current;
          while (cue < cues.length && ratio >= cues[cue].at) current = cues[cue++].expression;
          while (motionCue < motionCueList.length && ratio >= motionCueList[motionCue].at)
            pendingMotion = motionCueList[motionCue++].motion;
          advance(current, cue > 0, !!pendingMotion);
          if (pendingMotion) {
            playMotion(pendingMotion);
            pendingMotion = undefined;
          }
        }
        const visible = options.progress?.(ratio, silent, preview);
        if (visible) updateSubtitle(visible);
      };
      if (!audioBase64) {
        progress(1, 1, true);
        applyExpression();
        applyMotion();
        if (options.captionMs && (displayText?.text || options.progress))
          setTimeout(resolve, Math.min(6000, options.captionMs));
        else if ((expressions?.length || motions?.length) && !displayText?.text)
          setTimeout(resolve, 300);
        else resolve();
        return;
      }
      if (currentModel() && !motions?.length && !motionCueList.length && model._modelSetting?.getMotionCount('Talk') > 0) {
        model.startRandomMotion('Talk', LAppDefine.PriorityNormal);
      }

      audioManager
        .play(
          audioBase64,
          () => {
            applyExpression();
            applyMotion();
            if (displayText && !forwarded) {
              sendMessage({
                type: 'audio-play-start',
                stream_id: options.streamId,
                part: options.part,
                display_text: displayText,
                forwarded: true,
              });
            }
          },
          progress,
          options.feed,
          options.speed,
        )
        .then((played) => {
          options.onPlayback?.(!!played && !options.feed?.failed);
          if (played) progress(1, 1, options.feed?.failed);
          if (played) window.dispatchEvent(new Event('companion-played'));
        })
        .catch((error) => {
          options.onPlayback?.(false);
          progress(1, 1, true);
          console.error('Audio playback error', error);
          showBubbleToast(t('error.audioPlayback'), 'error', 2000);
        })
        .finally(resolve);
    });

  /**
   * Add a new audio task to the queue
   */
  const addAudioTask = async (options: AudioTaskOptions) => {
    const { aiState: currentState } = stateRef.current;

    if (currentState === 'interrupted') {
      console.log('Skipping audio task due to interrupted state');
      return;
    }

    audioTaskQueue.addTask(() => handleAudioPlayback(options));
  };

  return {
    addAudioTask,
    appendResponse,
    stopCurrentAudioAndLipSync,
  };
};
