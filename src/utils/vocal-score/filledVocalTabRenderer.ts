/**
 * filledVocalTabRenderer.ts
 * Rendu A4 Portrait Noir & Blanc d'une feuille autonome de Tablature de Chant remplie à 4 étages :
 * 1. TEMPS (encoches + marqueur triolet `T2 • (3)`), 2. SUBDIVISIONS (base 4 binaire, base 3 triolet,
 * soudures inter-temps `/`), 3. NOTES ou 0 (Lettres / Solfège / Degrés), 4. SYLLABES et `_`.
 */
import { buildTwoStaffMeasures, type ScoreStepLike } from './stepsToTwoStaffMeasures';
import type { TabPitchNotation } from './scoreTheoryHelper';
import { escXml, wrapA4PortraitScoreDocument } from './twoStaffSvgPrimitives';
import {
  GRID_UNITS_PER_BEAT,
  extractMeasureTabModel,
  isMeasureBeatTriplet,
  isTabStepSoundingActive,
  type MeasureTabModel,
  type TabEventCell,
} from './filledVocalTabModel';

export { extractMeasureTabModel, isMeasureBeatTriplet, type MeasureTabModel, type TabEventCell };

export interface FilledVocalTabOptions {
  notation?: TabPitchNotation;
  lang?: 'fr' | 'br';
}

function renderRoleMeasureRowHtml(
  roleBadge: string,
  measLabel: string,
  tabModel: MeasureTabModel
): string {
  const { beatsCount, beatIsTriplet, events } = tabModel;
  const totalCols = Math.max(GRID_UNITS_PER_BEAT, beatsCount * GRID_UNITS_PER_BEAT);
  const beatHeaders = Array.from({ length: beatsCount }, (_, b) => {
    const isTriplet = Boolean(beatIsTriplet[b]);
    const label = isTriplet ? `T${b + 1} • (3)` : `T${b + 1}`;
    const bgStyle = isTriplet ? 'background:#efefef;' : '';
    return `<th colspan="${GRID_UNITS_PER_BEAT}" data-beat="${b + 1}" data-triplet="${isTriplet ? 'true' : 'false'}" style="border:1px solid #000;border-right:1.6px solid #000;height:4.6mm;font-size:7.5pt;font-weight:900;${bgStyle}">${escXml(label)}</th>`;
  }).join('');

  const renderMergedRow = (rowKey: string, label: string, pick: (ev: TabEventCell) => string, bold = false) => {
    const tds = events.map((ev) => {
      const isBeatEnd = (ev.startUnit + ev.spanUnits) % GRID_UNITS_PER_BEAT === 0;
      const borderRight = isBeatEnd ? 'border-right:1.6px solid #000;' : 'border-right:1px dotted #000;';
      const val = pick(ev);
      return `<td colspan="${ev.spanUnits}" data-beat="${ev.beatIndex + 1}" style="border:1px solid #000;${borderRight}height:5mm;font-size:7.6pt;font-weight:${bold ? '900' : '700'};text-align:center;">${escXml(val)}</td>`;
    }).join('');
    return `<tr data-tab-row="${rowKey}"><td style="width:22mm;border:1px solid #000;border-right:1.8px solid #000;font-size:6.4pt;font-weight:900;padding:0 2px;text-align:left;">${label}</td>${tds}</tr>`;
  };

  return `<table data-measure-label="${escXml(measLabel)}" data-role="${escXml(roleBadge)}" style="width:100%;border-collapse:collapse;table-layout:fixed;margin-bottom:2.2mm;border:1.8px solid #000;">
    <colgroup><col style="width:22mm;"/>${Array.from({ length: totalCols }, () => '<col/>').join('')}</colgroup>
    <tr data-tab-row="temps"><th style="border:1px solid #000;border-right:1.8px solid #000;font-size:7pt;font-weight:900;background:#f3f3f3;">${escXml(measLabel)} • ${escXml(roleBadge)}</th>${beatHeaders}</tr>
    ${renderMergedRow('subdiv', 'SUBDIV.', (e) => e.subdivCode)}
    ${renderMergedRow('notes', 'NOTES / 0', (e) => e.noteCode, true)}
    ${renderMergedRow('syllables', 'SYLLABES', (e) => e.syllableCode, true)}
  </table>`;
}

export function renderFilledVocalTabPortraitHTML(
  projectOrPack: any,
  options: FilledVocalTabOptions = {}
): { html: string; rowsCount: number } {
  const notation = options.notation || 'letters';
  const lang = options.lang || 'fr';
  const model = buildTwoStaffMeasures(projectOrPack);
  const blocks: string[] = [];
  let hasAnyTriplet = false;

  const hasStepAct = (arr: ScoreStepLike[]) => arr.some((s) => isTabStepSoundingActive(s));

  const pushRoleBlock = (roleBadge: string, measLabel: string, steps: ScoreStepLike[], beatsCount: number, rhythmOnly?: boolean) => {
    const tabModel = extractMeasureTabModel(steps, beatsCount, model.keySig.rootPc, notation, lang, Boolean(rhythmOnly));
    if (tabModel.beatIsTriplet.some(Boolean)) hasAnyTriplet = true;
    blocks.push(renderRoleMeasureRowHtml(roleBadge, measLabel, tabModel));
  };

  for (const m of model.measures) {
    const mLbl = m.isPickup ? 'Ana.' : `M${m.measureNumber}`;
    if (m.isBaquePause) {
      if (m.pauseLabel) {
        blocks.push(`<div style="border:1.6px dashed #000;padding:1.8mm 3mm;margin-bottom:2mm;font-family:monospace;font-size:8.5pt;font-weight:900;text-align:center;">[ ${escXml(m.pauseLabel)} — Silence vocal (0) ]</div>`);
      }
      continue;
    }
    const pAct = hasStepAct(m.puxSteps);
    const cAct = hasStepAct(m.corSteps);
    if (m.isUnison && pAct) {
      pushRoleBlock('TUTTI', mLbl, m.puxSteps, m.beatsCount, m.puxRhythmOnly);
    } else {
      if (pAct) pushRoleBlock('PUX', mLbl, m.puxSteps, m.beatsCount, m.puxRhythmOnly);
      if (cAct) pushRoleBlock('COR', mLbl, m.corSteps, m.beatsCount, m.corRhythmOnly);
    }
  }

  const tripletLegend = hasAnyTriplet ? ' • (3) = Triolet (base 3)' : '';
  const pages: string[] = [];
  const perPage = 9;
  for (let i = 0; i < Math.max(1, blocks.length); i += perPage) {
    const slice = blocks.slice(i, i + perPage);
    const header = i === 0
      ? `<div style="border-bottom:2px solid #000;padding-bottom:2mm;margin-bottom:3mm;display:flex;justify-content:space-between;align-items:baseline;font-family:monospace;">
          <div><div style="font-size:13pt;font-weight:900;text-transform:uppercase;">${escXml(model.title)}</div><div style="font-size:8.5pt;font-weight:700;">Tablature de Chant 4 Étages • ${model.bpm} BPM • Tonalité Troupe : ${escXml(model.troupeKeyLabel)}${model.diapasonLabel ? ` • ${escXml(model.diapasonLabel)}` : ''}${tripletLegend}</div></div>
          <span style="border:1.5px solid #000;padding:1px 6px;font-size:8pt;font-weight:900;">${notation === 'solfege' ? 'SOLFÈGE' : notation === 'degrees' ? 'DEGRÉS' : 'LETTRES'}</span>
        </div>`
      : `<div style="text-align:right;font-family:monospace;font-size:8pt;font-weight:700;margin-bottom:2mm;">${escXml(model.title)} (suite)</div>`;
    pages.push(`<div class="vocal-score-portrait-page">${header}${slice.join('\n')}</div>`);
  }

  return {
    html: wrapA4PortraitScoreDocument(pages.join('\n'), `${model.title} — Tablature 4 Étages`),
    rowsCount: blocks.length,
  };
}
