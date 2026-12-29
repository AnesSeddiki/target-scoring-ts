export type Entity = 'Horus' | 'Strong';

/** Demo fixed tokens (assignment scope: two fictional users are enough). */
export const ENTITY_BY_TOKEN: Record<string, Entity> = {
  'horus-token-poncelet': 'Horus',
  'strong-token-poncelet': 'Strong',
};

export const DEMO_USERS = [
  { entity: 'Horus' as Entity, token: 'horus-token-poncelet' },
  { entity: 'Strong' as Entity, token: 'strong-token-poncelet' },
];
