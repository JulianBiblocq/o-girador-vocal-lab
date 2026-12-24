# Directives d'Agent — Cantador (`o-girador-vocal-lab`)

## 0. RÈGLE STRICTE DE NOMMAGE DES APPLICATIONS O GIRADOR
Utiliser exclusivement l'orthographe brésilienne pure (zéro apostrophe, zéro accent parasite, zéro majuscule interne avant `-or`, zéro francisation `ch`, cédille obligatoire sur **Dançador**) :
- **O Girador** | **Orquestrador** | **Organizador** | **Sequenciador** | **Cantador** | **Dançador** | **Mostrador** | **Afinador** *(actif en production — `SHOW_AFINADOR = true`, port `5178`, `hosting:afinador`, `https://afinador.o-girador.com`)*

## 1. Validation Explicite Obligatoire
Lorsque tu présentes un plan d'implémentation (via `implementation_plan.md`), demande toujours une confirmation écrite explicite de l'utilisateur avant d'exécuter le plan, même si l'auto-approbation est active.

## 2. Frontend Performance & DOM Optimization Rules (4 Commandements Absolus)
1. **Zero Render Thrashing** : Interdiction de `useState` ou mutations de store pour les événements audio haute fréquence ou `requestAnimationFrame`. Utiliser exclusivement `useRef` et la mutation directe du DOM.
2. **Zero Layout Thrashing** : Mesurer la géométrie uniquement au montage ou via `ResizeObserver`, jamais dans la boucle RAF.
3. **Priorité GPU (WAAPI)** : Utiliser uniquement `element.animate()` ou `transform: translate3d(...)` et `opacity`.
4. **Zustand "ID-Only"** : Abonnement atomique par ID dans les listes.

---
### 🛡️ Gouvernance Centralisée des Règles Firebase & Sécurité (Strict)
- **Autorité unique :** Les règles `firestore.rules` et `storage.rules` sont exclusivement pilotées et déployées par **Orquestrador** (`o-girador-orquestrador`).
- **Interdiction formelle dans ce dépôt :** ne jamais créer, modifier ou déployer de règles Firebase locales (`npm run deploy` cible exclusivement `hosting:vocal-lab`).

---
## 3. Règles Architecturales Permanentes

### A. Loi des Lignes Utiles (`220` / `280`), Mode Cliquet & Pacte d'Excellence (`src/`)
- **Loi des lignes utiles dans `src/`** (commentaires `//`, `/* ... */`, JSDoc et lignes vides exclus ; `src/locales/**` & `src/i18n/**` exemptés ; vigilance à **160** lignes utiles) :
  * Standard `src/**` : **`<= 220` lignes utiles** ; moteurs algorithmiques (`src/audio/**`, `src/music/**`, `src/dsp/**`) : **`<= 280` lignes utiles** ; **Mode Cliquet** (`newUsefulLines <= oldUsefulLines`) sur tout éventuel legacy.
  * Toute logique autonome dépassant ce seuil fait l'objet d'une extraction vers `src/components/...`, `src/hooks/...` ou `src/utils/...`.
- **Pacte d'Excellence (`04-excellence-and-deep-design.md`)** : options avant code sur choix structurants, zéro compression syntaxique, et **zéro `firebase deploy` / `git commit` / `git push` spontané** sans ordre explicite.

### B. Découplage Graphique & Lexique Métier
- Utiliser exclusivement les variables CSS et jetons sémantiques Cordel (`var(--cordel-bg)`, `var(--cordel-text)`, `var(--cordel-border)`).
- Interdiction absolue du mot `Bateria` en contexte Maracatu (`Batuque` / `Baque`) et du mot `IA` dans l'interface utilisateur.
- Ne jamais écraser le champ `referencePitch: string` (`'C4'`) lors de l'usage du diapason acoustique `referencePitchHz?: number` (`[415, 466]` Hz, défaut `440`).

### C. Web Audio, Protection du Microphone & Cadre strict Playwright
- Tout nœud audio dynamique doit être déconnecté (`node.disconnect()`) au démontage, et tout flux micro (`MediaStream`) arrêté (`track.stop()`) au repos.
- **Aucun test E2E Playwright** dans ce dépôt. La validation technique repose sur `cmd /c "npx tsc --noEmit"`, `npm test` et `cmd /c "npm run build"`.
- **Exception unique autorisée — Studio Média Hors-Ligne** : `@playwright/test` est autorisé exclusivement pour le studio local hors-ligne de captation visuelle/vidéo du guide (`scripts/capture-guide-media.mjs`), avec pare-feu réseau strict limité à `127.0.0.1:5177` et zéro écriture Cloud.

---
## RÈGLE STRICTE DES PORTS LOCAUX (ÉCOSYSTÈME O GIRADOR)
- **Orquestrador** : `5170` | **Sequenciador** : `5174` | **Organizador** / **Mostrador** : `5175` | **Dançador** : `5176` | **Cantador** : `5177` | **Afinador** *(actif en production)* : `5178`
- Interdiction de modifier le port local sans instruction explicite (`strictPort: true` obligatoire).

---
## 🔗 Intégrité des Liaisons de Bout en Bout (Zéro Rustine) & Audit de Clôture Multi-Lots
- **1. Zéro câblage de façade ni rustine silencieuse** : Interdiction de livrer un contrôle UI inerte (`cursor-not-allowed` non piloté par un `featureFlag` documenté), une constante codée en dur masquant un contrat dynamique (`440` au lieu de `referencePitchHz`, `groupId` figé), un `catch` silencieux masquant une erreur de contrat, ou un champ écrit dans Firestore/Storage mais ignoré par l'UI ou le moteur audio récepteur.
- **2. Preuve des 4 maillons à chaque lot (Émetteur → Stockage → Récepteur → Rendu UI/DSP)** : Toute liaison inter-modules ou inter-applications doit être vérifiée dans le code réel sur ses 4 maillons (schéma/casse à l'écriture, conformité aux règles SSOT d'`o-girador-orquestrador`, décodage/indexation exacte à la lecture, et rendu effectif dans le composant visuel ou le DSP audio) et couverte par un test automatisé de contrat.
- **3. Audit de clôture en lecture seule après tout chantier multi-lots** : À l'issue d'un chantier découpé en plusieurs lots (3 lots ou plus), un audit indépendant en lecture seule doit obligatoirement ré-inspecter tous les ponts modifiés et les fonctionnalités adjacentes non touchées directement (pour traquer régressions collatérales, champs orphelins ou asymétries résiduelles) avant le scellement final.

---
## 🎯 Routage Antigravity recommandé (Modèles Gemini 4)
Grille de choix du modèle et du niveau d'effort (intégrant **Gemini 4 Helium** niveaux `1` à `4`) :
- **Gemini 4 Hydrogen (`Medium` / `High`) & Gemini 4 Helium (`1` ou `2`) — Économique & rapide :** inspections rapides en lecture seule, vérifications ponctuelles, documentation, traductions `FR | PT-BR` et retouches UI/CSS très balisées.
- **Gemini 4 Helium (`3` ou `4`) — Intermédiaire gradué :** audits multi-fichiers approfondis en lecture seule (`Helium 4`), plans d'implémentation chiffrés (`countUsefulLines`) et modifications modulaires bien circonscrites.
- **Orchestrator (Neon) — Standard quotidien multi-fichiers :** implémentations validées touchant plusieurs composants/helpers avec exécution des tests et du build.
- **Gemini 4 Neon (`High` / `Extra`) — Ingénierie approfondie :** refactorisations délicates, découpage de monolithes en Mode Cliquet et logique métier dense.
- **Gemini 4 Carbon (`Medium` / `High`) — Dernier recours :** équations DSP/acoustiques, bugs temps-réel `AudioWorklet` tenaces ou arbitrages critiques sur `firestore.rules` / `storage.rules`.
- **Multi-agent `/swarm` :** désactivé par défaut pour préserver le quota.
