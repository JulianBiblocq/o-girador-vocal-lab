/**
 * useContinuousTakeController.ts
 * Contrôleur du cycle d'enregistrement continu et auto-découpage des patterns (< 110 lignes).
 */
import { useState, useRef, useCallback, useEffect } from 'react';
import type { ToadaProject } from '../../types/toadaProject.types';
import type { MetronomeEngine, ListeningMode } from '../../audio/MetronomeEngine';
import type { VocalRecorderEngine } from '../../audio/VocalRecorderEngine';
import { ContinuousTakeSession, type ContinuousPrompterSlotInfo } from '../../audio/continuousTakeRecorder';
import { sliceContinuousTakeAsync } from '../../utils/continuousTakeSlicer';
import { autoDetectAndApplyACappellaScaleToProject } from '../../audio/projectScaleAnalyzer';
import { useLanguage } from '../../i18n/LanguageContext';
import type { TakeRecordingMode } from './TakeModeSelector';
import { useVocalTransportStore } from '../../stores/useVocalTransportStore';
import { registerAudioKillSwitch, stopAllActiveAudioEngines } from '../../audio/sharedAudioContext';

export interface UseContinuousTakeControllerParams {
  project: ToadaProject;
  loadProject: (p: ToadaProject) => void;
  engine: MetronomeEngine;
  recorder: VocalRecorderEngine;
  listeningMode: ListeningMode;
  selectedDeviceId: string;
  selectedOutputDeviceId: string;
  activeLivret: string;
  takeBpm?: number;
  backingInHeadphones?: boolean;
}

export function useContinuousTakeController(params: UseContinuousTakeControllerParams) {
  const { project, loadProject, engine, recorder, listeningMode, selectedDeviceId, selectedOutputDeviceId, activeLivret, takeBpm, backingInHeadphones = true } = params;
  const { language } = useLanguage();
  const [takeMode, setTakeMode] = useState<TakeRecordingMode>('pattern');
  const [isContinuousActive, setIsContinuousActive] = useState(false);
  const [prompterInfo, setPrompterInfo] = useState<ContinuousPrompterSlotInfo | null>(null);
  const [counterRoleCueEnabled, setCounterRoleCueEnabled] = useState<boolean>(true);

  const sessionRef = useRef<ContinuousTakeSession>(new ContinuousTakeSession());
  const activeTakeBpmRef = useRef<number>(takeBpm ?? project.bpm ?? 88);
  const setIsRecording = useVocalTransportStore((s) => s.setIsRecording);

  const abortContinuous = useCallback(() => {
    sessionRef.current.stop(recorder, engine);
    setIsContinuousActive(false);
    setPrompterInfo(null);
    setIsRecording(false);
  }, [recorder, engine, setIsRecording]);

  const handleFinishContinuous = useCallback(async (pcm: Float32Array, sampleRate: number, marginBeforeM0Sec: number) => {
    if (takeMode === 'pattern') return;
    const targetRole = takeMode;
    setIsContinuousActive(false);
    setPrompterInfo(null);
    setIsRecording(false);
    const { updatedPatterns, processedCount } = await sliceContinuousTakeAsync(
      project,
      targetRole,
      pcm,
      sampleRate,
      marginBeforeM0Sec,
      activeTakeBpmRef.current
    );
    const baseProject = { ...project, patterns: updatedPatterns };
    const nextProject = processedCount > 0 ? autoDetectAndApplyACappellaScaleToProject(baseProject, language) : baseProject;
    loadProject(nextProject);
    const roleLabel = targetRole === 'puxador' ? 'Puxador' : 'Coro';
    window.dispatchEvent(new CustomEvent('app-toast', {
      detail: { message: `Prise continue ${roleLabel} : ${processedCount} patterns découpés et calés !`, type: 'success' },
    }));
  }, [takeMode, project, loadProject, setIsRecording, language]);

  const handleToggleContinuous = useCallback(async () => {
    if (takeMode === 'pattern') return;
    if (isContinuousActive) {
      const actualSampleRate = recorder.getSampleRate() || engine.getContext()?.sampleRate || 48000;
      const pcm = sessionRef.current.stop(recorder, engine);
      if (pcm && pcm.length > 0) {
        handleFinishContinuous(pcm, actualSampleRate, 0);
      } else {
        setIsContinuousActive(false);
        setPrompterInfo(null);
      }
      return;
    }

    stopAllActiveAudioEngines('continuous-recorder');
    registerAudioKillSwitch('continuous-recorder', abortContinuous);
    const resolvedTakeBpm =
      typeof takeBpm === 'number' && Number.isFinite(takeBpm) && takeBpm > 20
        ? takeBpm
        : (project.bpm || 88);
    activeTakeBpmRef.current = resolvedTakeBpm;
    setIsContinuousActive(true);
    await sessionRef.current.start({
      project,
      targetRole: takeMode,
      engine,
      recorder,
      listeningMode,
      selectedDeviceId,
      selectedOutputDeviceId,
      takeBpm: resolvedTakeBpm,
      counterRoleCueEnabled,
      backingInHeadphones,
      onPrompterUpdate: (info) => setPrompterInfo(info),
      onComplete: (pcm, sr, margin) => handleFinishContinuous(pcm, sr, margin),
    });
  }, [takeMode, isContinuousActive, abortContinuous, project, engine, recorder, listeningMode, selectedDeviceId, selectedOutputDeviceId, takeBpm, counterRoleCueEnabled, backingInHeadphones, handleFinishContinuous]);

  const getContinuousLiveStatus = useCallback(() => sessionRef.current.getLiveStatus(), []);

  useEffect(() => {
    if (isContinuousActive) setIsRecording(true);
    if (activeLivret !== 'prise' && isContinuousActive) {
      sessionRef.current.stop(recorder, engine);
      const tid = window.setTimeout(abortContinuous, 0);
      return () => window.clearTimeout(tid);
    }
  }, [activeLivret, isContinuousActive, abortContinuous, setIsRecording, recorder, engine]);

  useEffect(() => () => { abortContinuous(); }, [abortContinuous]);

  return {
    takeMode,
    setTakeMode,
    isContinuousActive,
    prompterInfo,
    counterRoleCueEnabled,
    setCounterRoleCueEnabled,
    getContinuousLiveStatus,
    handleToggleContinuous,
  };
}
