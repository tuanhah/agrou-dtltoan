import { ROLE_DEFINITIONS, RoleId } from '@/werewolf/RoleDefinitions';
import './match-extras.css';

/** The cards dealt in this match and how many of each: everybody may reason with them. */
export function rolesHtml(roles: readonly RoleId[]): string {
  const counts = new Map<RoleId, number>();
  for (const id of roles) counts.set(id, (counts.get(id) ?? 0) + 1);
  if (!counts.size) return '';
  return `<b>Các vai trong ván</b>${[...counts]
    .map(([id, n]) => `<span><img src="/assets/cards/${id}.png" alt="" />${ROLE_DEFINITIONS[id].nameVi}${n > 1 ? ` ×${n}` : ''}</span>`)
    .join('')}`;
}
