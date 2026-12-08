/**
 * firebaseClient.ts
 * Initialisation Firebase SSO, Google Auth, Firestore & Storage partagé (< 140 lignes).
 */
import { signInWithCustomToken, GoogleAuthProvider, signInWithPopup, signOut, type User } from 'firebase/auth';
import { collection, doc, getDoc, getDocs, query, where, limit } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import app, { auth, db } from '../firebase/config';
import type { ToadaDocument } from '../types/toadaDocument.types';
import { type ToadaProject, DEFAULT_TOADA_BPM } from '../types/toadaProject.types';
import { isVaralSong, normalizeToadaDoc, mergeAndDeduplicateToadas, findDocByIdOrNormalizedTitle } from '../utils/varalSongFilter';
import { normalizeHarmonyGrid, normalizeLexiconList, normalizeQuizList } from '../utils/toadaDocNormalizer';
import { buildGroupCandidates } from './activeTenantResolver';
import { sanitizePitchHz } from '../utils/pitchHzContract';
import { sanitizeProjectStepsInvariants } from '../utils/vocalStepInvariants';

export type { ToadaDocument };
export const storage = getStorage(app);

export async function handleSsoUrlToken(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('ssoToken') || params.get('token');
    if (!token) return false;
    await signInWithCustomToken(auth, token);
    const url = new URL(window.location.href);
    url.searchParams.delete('ssoToken');
    url.searchParams.delete('token');
    window.history.replaceState({}, document.title, url.pathname + (url.search ? url.search : '') + url.hash);
    return true;
  } catch (err) {
    console.warn('[firebaseClient] Échec authentification SSO :', err);
    return false;
  }
}

export const signInWithGoogle = async (): Promise<User | null> => (await signInWithPopup(auth, new GoogleAuthProvider())).user;
export const logoutUser = (): Promise<void> => signOut(auth);

export async function getUserGroupId(uid: string): Promise<string | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (snap.exists()) return snap.data().groupId || null;
  } catch {}
  return null;
}

export async function fetchOrganizadorToadas(groupId?: string | null): Promise<ToadaDocument[]> {
  const effectiveGroup = groupId || (auth.currentUser?.uid ? await getUserGroupId(auth.currentUser.uid) : null);
  const groupCandidates = buildGroupCandidates(effectiveGroup);
  if (groupCandidates.length === 0) return [];
  const primaryDocs: ToadaDocument[] = [], seenIds = new Set<string>();
  const addSnap = (snap: any) => snap?.forEach((d: any) => {
    if (!seenIds.has(d.id) && isVaralSong(d.data())) { seenIds.add(d.id); primaryDocs.push(normalizeToadaDoc(d.id, d.data())); }
  });

  try {
    const docsRef = collection(db, 'documents'), gFilter = where('groupId', 'in', groupCandidates);
    const [s1, s2, s3] = await Promise.all([
      getDocs(query(docsRef, gFilter, where('type', '==', 'song'))).catch(() => null),
      getDocs(query(docsRef, gFilter, where('categoryId', '==', 'Toadas'))).catch(() => null),
      getDocs(query(docsRef, gFilter, limit(300))).catch(() => null),
    ]);
    addSnap(s1); addSnap(s2); addSnap(s3);
  } catch (err) { console.warn('[firebaseClient] Erreur documents :', err); }

  const repertoireDocs: { id: string; data: any }[] = [];
  for (const gId of groupCandidates) {
    try {
      const repSnap = await getDocs(query(collection(db, 'associations', gId, 'repertoire'), limit(150)));
      repSnap.forEach((d) => repertoireDocs.push({ id: d.id, data: d.data() }));
    } catch {}
  }
  return mergeAndDeduplicateToadas(primaryDocs, repertoireDocs);
}

export async function fetchOrganizadorToadaById(songId: string, groupId?: string | null, songTitle?: string | null): Promise<ToadaDocument | null> {
  try {
    const docSnap = await getDoc(doc(db, 'documents', songId));
    if (docSnap.exists() && isVaralSong(docSnap.data())) return normalizeToadaDoc(docSnap.id, docSnap.data());
  } catch {}

  const effectiveGroup = groupId || (auth.currentUser?.uid ? await getUserGroupId(auth.currentUser.uid) : null);
  const groupCandidates = buildGroupCandidates(effectiveGroup);
  for (const gId of groupCandidates) {
    try {
      const pSnap = await getDoc(doc(db, 'associations', gId, 'repertoire', songId));
      if (pSnap.exists()) {
        const pData = pSnap.data(), toadaDocId = pData.toadaDocId || pData.toadaId;
        if (toadaDocId && toadaDocId !== songId) {
          const linked = await fetchOrganizadorToadaById(toadaDocId, groupId, songTitle);
          if (linked) { linked.repertoireId = pSnap.id; return linked; }
        }
        if (isVaralSong(pData)) return normalizeToadaDoc(pSnap.id, pData, pSnap.id);
      }
    } catch {}
  }

  try {
    const all = await fetchOrganizadorToadas(groupId);
    const matched = findDocByIdOrNormalizedTitle(all, songId) || findDocByIdOrNormalizedTitle(all, songTitle);
    if (matched) return matched;
  } catch {}
  return null;
}

export async function fetchToadaPackById(toadaId: string): Promise<ToadaProject | null> {
  try {
    const snap = await getDoc(doc(db, 'toada_packs', toadaId));
    if (!snap.exists()) return null;
    const d = snap.data();
    const globalHarmonyGrid = normalizeHarmonyGrid(d.globalHarmonyGrid || d.harmonyGrid || d.metadata?.globalHarmonyGrid);
    const resolvedBpm = Number(d.bpm || d.metadata?.bpm || d.project?.bpm || DEFAULT_TOADA_BPM);
    const transpositionSemitones = Number(d.transpositionSemitones ?? d.metadata?.transpositionSemitones ?? d.toadaMeta?.transpositionSemitones ?? 0);
    const toadaMeta = d.toadaMeta || {
      id: d.id || snap.id, titre: d.title || d.metadata?.title || 'Toada Cloud', bpmDefaut: resolvedBpm,
      tonaliteDefaut: d.troupeKey || d.metadata?.troupeKey, tonaliteChanteeOrigine: d.sungKey || d.metadata?.sungKey,
      transpositionSemitones,
      notesLexique: normalizeLexiconList(d.notesLexique || d.metadata?.notesLexique),
      questionsQcm: normalizeQuizList(d.questionsQcm || d.metadata?.questionsQcm),
    };
    if (d.troupeKey) toadaMeta.tonaliteDefaut = d.troupeKey;
    if (d.sungKey) toadaMeta.tonaliteChanteeOrigine = d.sungKey;
    toadaMeta.transpositionSemitones = transpositionSemitones;
    if (!toadaMeta.notesLexique?.length && (d.notesLexique || d.metadata?.notesLexique)) toadaMeta.notesLexique = normalizeLexiconList(d.notesLexique || d.metadata?.notesLexique);
    if (!toadaMeta.questionsQcm?.length && (d.questionsQcm || d.metadata?.questionsQcm)) toadaMeta.questionsQcm = normalizeQuizList(d.questionsQcm || d.metadata?.questionsQcm);
    if (globalHarmonyGrid && !toadaMeta.harmonyGrid) toadaMeta.harmonyGrid = globalHarmonyGrid;

    return sanitizeProjectStepsInvariants({
      id: d.id || snap.id, title: d.title || d.metadata?.title || 'Toada Cloud', bpm: resolvedBpm,
      timeSignature: d.timeSignature || d.metadata?.timeSignature || d.project?.timeSignature || '4/4',
      sungScaleRoot: d.sungScaleRoot || toadaMeta.sungScaleRoot, sungScaleMode: d.sungScaleMode || toadaMeta.sungScaleMode,
      troupeScaleRoot: d.troupeScaleRoot || toadaMeta.troupeScaleRoot, transpositionSemitones,
      referencePitchHz: sanitizePitchHz(d.referencePitchHz ?? d.metadata?.referencePitchHz ?? toadaMeta.referencePitchHz),
      recordedAtPitchHz: d.recordedAtPitchHz ? sanitizePitchHz(d.recordedAtPitchHz) : undefined,
      patterns: (d.patterns || []).map((p: any, idx: number) => ({ ...p, cardIndex: p.cardIndex ?? idx, bpm: p.bpm ?? p.baseBpm ?? resolvedBpm, baseBpm: p.baseBpm ?? p.bpm ?? resolvedBpm })),
      slots: d.slots || d.arrangementSlots || [], activePatternId: (d.patterns && d.patterns[0]?.id) || 'pattern_puxador_1',
      toadaMeta, globalHarmonyGrid, harmonyConfig: d.harmonyConfig,
    });
  } catch (err) {
    console.error(`[firebaseClient] Erreur toada pack ${toadaId} :`, err);
    return null;
  }
}
