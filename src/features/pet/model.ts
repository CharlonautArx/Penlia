export type Pet = {
  name?: string;
  proposal?: { name: string; at: number };
  energy: number;
  vitality: number;
  waiting?: { side: 'mine' | 'theirs'; at: number };
  seen: string[];
  creditTimes?: number[];
  fedEvents?: string[];
  last?: { kind: 'named' | 'chat' | 'food'; at: number; label?: string };
  mood?: string;
};
export type PetDocument = Record<string, Pet>;
export type PetChatEvent = { id: string; timestamp: number; mine: boolean };

export const defaultPetName = 'Ulu';

export const emptyPet = (): Pet => ({ energy: 0, vitality: 0, seen: [] });

export function proposeName(pet: Pet, name: string, at: number) {
  const form = name.trim();
  if (!form || Array.from(form).length > 16 || form === pet.name || pet.proposal?.name === form) return pet;
  return { ...pet, proposal: { name: form, at } };
}

export function confirmName(pet: Pet, at: number, byOther: boolean) {
  if (!pet.proposal || !byOther) return pet;
  return { ...pet, name: pet.proposal.name, proposal: undefined, vitality: pet.name ? pet.vitality : 45,
    last: { kind: 'named' as const, at } };
}

const DAY = 86_400_000;
const CREDIT_COOLDOWN = 120_000;

export const energyMeal = { cost: 4, gain: 7, label: '聊天能量' } as const;

export function creditConversation(pet: Pet, events: PetChatEvent[]) {
  if (!pet.name) return pet;
  const seen = new Set(pet.seen);
  let next = pet;
  for (const event of events.slice(-160)) {
    if (!event.id.startsWith('simulated-') || seen.has(event.id) || !Number.isFinite(event.timestamp)) continue;
    seen.add(event.id);
    const side = event.mine ? 'mine' : 'theirs';
    const latestCredit = (next.creditTimes ?? []).at(-1);
    if (event.timestamp < (next.waiting?.at ?? latestCredit ?? 0)) continue;
    if (next.waiting?.side === side) continue;
    if (!next.waiting) {
      next = { ...next, waiting: { side, at: event.timestamp } };
      continue;
    }
    const creditTimes = (next.creditTimes ?? []).filter(time => event.timestamp - time < DAY);
    const eligible = creditTimes.length < 4 && (latestCredit === undefined || event.timestamp - latestCredit >= CREDIT_COOLDOWN);
    next = eligible ? { ...next, waiting: undefined, creditTimes: [...creditTimes, event.timestamp],
      energy: Math.min(99, next.energy + 4), vitality: Math.min(100, next.vitality + 2), mood: undefined,
      last: { kind: 'chat', at: event.timestamp } } : { ...next, waiting: undefined, creditTimes };
  }
  return seen.size === pet.seen.length ? next : { ...next, seen: [...seen].slice(-192) };
}

export function feedPet(pet: Pet, operationId: string, at: number) {
  if (!pet.name || pet.energy < energyMeal.cost || !operationId || pet.fedEvents?.includes(operationId)) return pet;
  return { ...pet, energy: pet.energy - energyMeal.cost, vitality: Math.min(100, pet.vitality + energyMeal.gain),
    fedEvents: [...(pet.fedEvents ?? []).slice(-31), operationId], mood: '心满意足，想在你身旁多待一会儿',
    last: { kind: 'food' as const, at, label: energyMeal.label } };
}

export function migratePetDocuments(data: PetDocument) {
  let result = data;
  for (const [id, pet] of Object.entries(data)) {
    if ('fingerprints' in pet) {
      const { fingerprints: _old, ...clean } = pet as Pet & { fingerprints?: unknown };
      if (result === data) result = { ...data };
      result[id] = clean;
    }
  }
  return result;
}

export function petMood(pet: Pet) {
  return pet.mood ?? (pet.vitality >= 80 ? '精神不错，想在你们身边转转' : pet.vitality >= 55 ? '被陪伴得刚刚好' : '安静待在你们身边');
}
