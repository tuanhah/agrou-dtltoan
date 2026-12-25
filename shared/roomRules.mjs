/** Optional rules a host can switch on, shared by the game client and the room server. All are off by default. */
export const ROOM_RULES = Object.freeze([
  { id: 'calmFirstNight', nameVi: 'Đêm đầu yên bình', hintVi: 'Đêm 1 chưa ai bị hại: Sói chỉ nhận mặt nhau' },
  { id: 'revealRoles', nameVi: 'Lật vai người chết', hintVi: 'Cả làng thấy lá bài của người vừa rời làng' },
  { id: 'lastWords', nameVi: 'Lời trăn trối', hintVi: 'Người bị treo cổ được nói 15 giây cuối' },
  { id: 'revoteOnTie', nameVi: 'Bầu lại khi hòa', hintVi: 'Hòa phiếu thì bỏ phiếu lại một lần' },
  { id: 'hiddenVotes', nameVi: 'Giấu số phiếu', hintVi: 'Chỉ thấy tổng phiếu khi đã hết giờ' },
]);

export const LAST_WORDS_SECONDS = 15;

/** Every rule as true or false from untrusted input; anything else is dropped. */
export function normalizeRules(raw) {
  const given = raw && typeof raw === 'object' ? raw : {};
  return Object.fromEntries(ROOM_RULES.map(({ id }) => [id, given[id] === true]));
}

/** The same choices in the words of the rules engine. */
export function engineRules(raw) {
  const rules = normalizeRules(raw);
  return {
    calmFirstNight: rules.calmFirstNight,
    lastWords: rules.lastWords,
    revealRoleOnDeath: rules.revealRoles,
    voteTiePolicy: rules.revoteOnTie ? 'revote' : 'no_elimination',
    voteDisclosureMode: rules.hiddenVotes ? 'secret_until_reveal' : 'anonymous_live',
  };
}
