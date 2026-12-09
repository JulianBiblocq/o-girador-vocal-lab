/**
 * i18n.types.ts
 * Typage strict du moteur i18n pour O Girador - Atelier Vocal (Oficina Vocal).
 */
import type { slicerTranslationsFr } from './slicerTranslationsFr'; import type { toadaSheetTranslationsFr } from './toadaSheetTranslationsFr';
import type { treinoSubTranslationsFr } from './treinoSubTranslationsFr'; import type { tessituraTranslationsFr } from './tessituraTranslationsFr'; import type { harmonyTranslationsFr } from './harmonyTranslationsFr';
import type { CloudToadaTranslations } from './cloudToadaTranslations.types';
import type { LexiconTranslations } from './lexiconTranslations.types';
import type { LivretNavTranslations } from './livretNavTranslations.types';
import type { uiPolishTranslationsFr } from './uiPolishTranslationsFr';
import type { FitaBandeirolasTranslations } from './fitaBandeirolasTranslations.types';
import type { PitchDialTranslations } from './pitchDialTranslations.types';
import type { PhaseBRecoveryTranslations } from './phaseBRecoveryTranslations.types';
import type { ExportCleanupTranslations } from './exportCleanupTranslations.types';
import type { FinishingPolishTranslations } from './finishingPolishTranslations.types';
import type { ScaleTuningTranslations } from './scaleTuningTranslations.types';
import type { PuxadorProfileTranslations } from './puxadorProfileTranslations.types';
import type { Lot11aStudioTriageTranslations } from './lot11aStudioTriageTranslations.types';

export type Locale = 'fr' | 'br';
export type TranslationParams = Record<string, string | number>;
export type SlicerTranslations = typeof slicerTranslationsFr; export type ToadaSheetTranslations = typeof toadaSheetTranslationsFr;
export type TreinoSubTranslations = typeof treinoSubTranslationsFr; export type TessituraTranslations = typeof tessituraTranslationsFr; export type HarmonyTranslations = typeof harmonyTranslationsFr;
export type UiPolishTranslations = typeof uiPolishTranslationsFr;

export interface VocalLabTranslationsCore {
  appTitle: string; appSubtitle: string; themeToggle: string;
  tabLivret1: string; tabLivret2: string; tabLivret3: string;
  patternLibraryTitle: string; addPuxadorPattern: string; addCoroPattern: string;
  rolePuxador: string; roleCoro: string; patternAudioRecorded: string; patternAudioMissing: string;
  editPatternNameTooltip: string; deletePatternTooltip: string;
  conductorTitle: string; addConductorBlock: string; playFullToada: string; stopFullToada: string;
  railPuxador: string; railCoro: string; emptySlot: string; blockLabel: string;
  cueSelectorLabel: string; cueNone: string; cueAutoPrevious: string; cueCustomPrefix: string; cueReadyBadge: string;
  swapPuxadorCoroBtn: string; swapRolesTooltip: string; duplicateVariation: string; duplicateVariationTooltip: string;
  scopeAll: string; scopeActive: string; scopeSelected: string; selectAll: string; deselectAll: string; selectPatternCheckbox: string;
  importPreconfigTitle: string; importDefaultBpm: string; importMeasuresPerLine: string; importAnacrusisDefault: string;
  btnSaveToada: string; btnSavedSuccess: string; saveToadaTooltip: string; toadaSavedToast: string; saveAndExportMenu: string; exportFullSongWav: string; wavExportSuccess: string;
  pattern_variants_title: string; variant_speed_nominal: string; variant_speed_slow: string; variant_speed_extra: string;
  variant_add_speed_3: string; variant_remove_speed_3: string; variant_pitch_ref: string; variant_pitch_low: string;
  variant_pitch_high: string; variant_add_pitch_3: string; variant_remove_pitch_3: string; variant_pitch_fork_hint: string;
  variant_pitch_nominal: string; variant_status_recorded: string; variant_status_pending: string;
  variant_tempo_banner: string; variant_pitch_banner: string; export_toada_pack: string; export_toada_pack_success: string;
  variant_stepper_pitch_ref: string; variant_stepper_pitch_low: string; variant_stepper_pitch_high: string;
  variant_stepper_speed_2: string; variant_stepper_speed_3: string; variant_tone_unit: string; variant_semitone_unit: string;
  trainer_scope_pattern: string; trainer_scope_toada: string;
  trainer_role_coro: string; trainer_role_puxador: string; trainer_role_all: string;
  trainer_guide_accompanied: string; trainer_guide_voice_only: string; trainer_guide_autonomous: string;
  trainer_speed_nominal: string; trainer_speed_slow: string;
  karaoke_your_turn: string; karaoke_listen_guide: string; karaoke_no_lyrics: string;
  btn_start_training: string; btn_stop_training: string;
  btn_listen_student_duo: string; btn_listen_student_solo: string;
  trainer_accuracy_badge: string; export_student_report: string; student_report_filename: string;
  pendulumIdleTitle: string; pendulumStatusIdle: string;
  pendulumStatusPrecount: string; pendulumStatusRec: string; pendulumSyncImpact: string;
  phasePrecount: string; phaseAnacrusis: string; phaseSinging: string; phaseCompletedTitle: string;
  metricTitle: string; timeSignature: string; tempoBpm: string; measuresCount: string;
  subdivisions: string; elanAnacrusis: string; measure1: string; measureAbbr: string;
  btnStartRecording: string; btnStopRecording: string; recordBtnStop: string; measureUnitShort: string;
  listeningModeTitle: string; modeHeadphones: string; modeVisual: string;
  referencePitch: string; octave: string; octaveShort: string; testPitch: string; clickVolumeLabel: string;
  note_C: string; note_Cs: string; note_D: string; note_Ds: string; note_E: string; note_F: string; note_Fs: string; note_G: string; note_Gs: string; note_A: string; note_As: string; note_B: string;
  solfege_C: string; solfege_Cs: string; solfege_D: string; solfege_Ds: string; solfege_E: string; solfege_F: string; solfege_Fs: string; solfege_G: string; solfege_Gs: string; solfege_A: string; solfege_As: string; solfege_B: string;
  audioDevices: string; soundCardDevices: string; devicePanelTitle: string;
  connected: string; deviceConnectedBadge: string; refresh: string; deviceRefreshBtn: string;
  authorizeAudio: string; micInputPureDirect: string; deviceMicInputLabel: string;
  headphonesOutputDirect: string; deviceOutputLabel: string; clickAuthorizeAudio: string;
  defaultMicLabel: string; defaultOutputLabel: string;
  calibReadyBadge: string; calibRecalibrateBtn: string;
  calibNewDeviceWarn: string; calibNewDeviceWarnBtn: string;
  calibBtnFirstTime: string; calibBtnRecalibrate: string;
  calibMethodAutoPing: string; calibMethodHumanSync: string;
  calibAutoPingTooltip: string; calibHumanSyncTooltip: string;
  calibPingInstruction: string; calibPingFailed: string;
  calibRetryPing: string; calibCancelTooltip: string;
  calibStepListen: string; calibStepClap: string;
  calibStepCompute: string; calibClapBadge: string; calibAutoTestBadge: string;
  waveformTitle: string; trimStartFlag: string; trimEndFlag: string; trimHelpNotice: string; calageAnchorT1Label: string;
  zoomSeeStart: string; zoomSeeEnd: string; zoomComplete: string;
  zoomInTitle: string; zoomOutTitle: string; zoomSeeStartTitle: string; zoomSeeEndTitle: string;
  lowCutStudio: string; clarityDeEsser: string; clarityDeEsserTooltip: string; clickWitness: string; listenTakeAgain: string; extractMelodyAndLyrics: string;
  offsetMeasure1: string; anacrusisLabel: string; anacrusisBeats: string;
  cleanDurationLabel: string; stopTake: string; rerecordTake: string; normalizedVolume: string;
  toolPointer: string; toolGlue: string; toolCut: string; toolErase: string; toolText: string;
  undo: string; redo: string; scaleLabel: string; smoothingLabel: string;
  smoothingFine: string; smoothingWide: string;
  scaleChromatic: string; scaleMajor: string; scaleNaturalMinor: string;
  scaleMixolydian: string; scaleDorian: string; scalePentatonicMinor: string; scalePentatonicMajor: string;
  rulerMeasures: string; rulerBeats: string; rulerElan: string; rulerMeasure1: string;
  pianoRollHint: string;
  modeIsolatedVoice: string; modeSynthesizer: string; modeDuo: string;
  metronomeClick: string; backToRecording: string; downloadPack: string; stopPlayback: string;
  letraTitle: string; alignBtn: string; syllableCount: string; syntaxGuide: string;
  letraNoActiveNotes: string; letraSpaceBadge: string; letraTiedBadge: string;
  letraSpaceTooltip: string; letraTiedTooltip: string;
  letraWordsLabel: string; letraEmptyWords: string;
  footerSandbox: string; footerPack: string;
  listenPitch: string; doubleClickRename: string; puxadorSectionTitle: string; coroSectionTitle: string; midiLockedTake1Notice: string;
  melodyneTitle: string; melodyneSliderLabel: string; melodynePresetRaw: string;
  melodynePresetNatural: string; melodynePresetLocked: string; melodyneLinkedHint: string; melodyneProcessing: string;
  mirrorToCoro: string; mirrorToPuxador: string;
  mirrorToCoroTooltip: string; mirrorToPuxadorTooltip: string;
  syncBadge: string; unlinkTooltip: string;
  toolMelodyneCut: string; toolMelodyneCutTooltip: string;
  melodyneAttackSlider: string; reExtractNotes: string; reExtractNotesConfirm: string; reExtractNotesTooltip: string; reExtractSuccessToast: string;
  openPack: string; openPackTooltip: string; exportPack: string; exportPackTooltip: string;
  packLoadSuccess: string; packLoadError: string;
  dialogConfirm: string; dialogCancel: string; dialogOk: string; dialogAlertTitle: string; dialogConfirmTitle: string;
  deletePatternConfirm: string; deletePatternTitle: string; resetRecordingConfirm: string; resetRecordingTitle: string;
  melodynePitchCenter: string; melodyneFlatten: string; melodyneCreateZoneBtn: string; melodyneWholePhraseBtn: string;
  melodyneDeleteZoneBtn: string; melodyneResetZoneBtn: string; melodyneNoZoneSelected: string; melodyneZoneActiveBadge: string; melodyneZoneHelpHint: string; melodyneRailLabel: string;
  melodyneShiftDownOct: string; melodyneShiftUpOct: string; melodyneAlignToBricks: string; melodynePurgeBtn: string; melodynePurgeTooltip: string; melodynePurgeToast: string;
  pwaInstallBtn: string;
}

export type VocalLabTranslations = VocalLabTranslationsCore & SlicerTranslations & ToadaSheetTranslations &
  TreinoSubTranslations & TessituraTranslations & HarmonyTranslations & CloudToadaTranslations & LexiconTranslations & LivretNavTranslations & UiPolishTranslations & FitaBandeirolasTranslations & PitchDialTranslations & PhaseBRecoveryTranslations & ExportCleanupTranslations & FinishingPolishTranslations & ScaleTuningTranslations & PuxadorProfileTranslations & Lot11aStudioTriageTranslations;

export type TranslationKey = keyof VocalLabTranslations;
