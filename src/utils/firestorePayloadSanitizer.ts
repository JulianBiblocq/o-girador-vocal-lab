/**
 * firestorePayloadSanitizer.ts
 * Assainisseur récursif pur des payloads Firestore (SDK v13) (< 45 L utiles).
 * Supprime toute clé à valeur `undefined` dans les objets/tableaux tout en préservant
 * intacts les objets spéciaux Firestore (`FieldValue`, `deleteField()`, `serverTimestamp()`, `Timestamp`, `Date`, etc.).
 */

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isFirestoreSpecialObject(value: object): boolean {
  const record = value as Record<string, unknown>;
  if (typeof record._methodName === 'string' && record._methodName.length > 0) {
    return true;
  }
  if (
    typeof record.toDate === 'function' &&
    typeof record.seconds === 'number' &&
    typeof record.nanoseconds === 'number'
  ) {
    return true;
  }
  if (typeof record.isEqual === 'function' && typeof record.firestore === 'object') {
    return true;
  }
  return false;
}

/**
 * Supprime récursivement toute valeur `undefined` dans les objets simples et tableaux
 * destinés à `setDoc` / `updateDoc` / `addDoc`, sans altérer les sentinelles Firestore ni les instances de classe.
 */
export function stripUndefinedFirestoreDeep<T>(input: T): T {
  if (input === null || input === undefined || typeof input !== 'object') {
    return input;
  }
  if (Array.isArray(input)) {
    const cleanedList: unknown[] = [];
    for (const item of input) {
      if (item !== undefined) {
        cleanedList.push(stripUndefinedFirestoreDeep(item));
      }
    }
    return cleanedList as unknown as T;
  }
  if (!isPlainObject(input) || isFirestoreSpecialObject(input)) {
    return input;
  }
  const cleanedObj: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value !== undefined) {
      cleanedObj[key] = stripUndefinedFirestoreDeep(value);
    }
  }
  return cleanedObj as T;
}
