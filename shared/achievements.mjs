/**
 * Achievements of DTL. The server counts them from finished online matches only;
 * the browser uses the same list to show conditions and progress, never to unlock.
 * `counter` names a column added up over a player's matches (see server/social.mjs).
 */
export const ACHIEVEMENTS = Object.freeze([
  { id: 'new', name: 'Người mới của làng', rule: 'Hoàn thành ván trực tuyến đầu tiên', counter: 'matches', goal: 1 },
  { id: 'detective', name: 'Thám tử đại tài', rule: 'Soi trúng Sói 5 lần khi là Tiên Tri', counter: 'wolf_finds', goal: 5 },
  { id: 'wolf', name: 'Sói gian xảo', rule: 'Thắng 5 ván khi là Ma Sói hoặc Sói Trắng', counter: 'wolf_wins', goal: 5 },
  { id: 'witch', name: 'Phù thủy cứu làng', rule: 'Cứu sống 3 nạn nhân bằng thuốc cứu', counter: 'witch_saves', goal: 3 },
  { id: 'guard', name: 'Bảo vệ tận tụy', rule: 'Chặn 3 lần tấn công của Sói khi là Bảo Vệ', counter: 'guard_blocks', goal: 3 },
  { id: 'oracle', name: 'Bậc thầy suy luận', rule: 'Bỏ 20 phiếu đúng đối thủ của mình', counter: 'correct_votes', goal: 20 },
  { id: 'chief', name: 'Trưởng Làng uy tín', rule: 'Thắng 3 ván khi từng làm Trưởng Làng', counter: 'chief_wins', goal: 3 },
  { id: 'legend', name: 'Huyền thoại DTL', rule: 'Thắng 50 ván trực tuyến', counter: 'wins', goal: 50 },
]);

export const REPORT_REASONS = Object.freeze({
  abuse: 'Xúc phạm, quấy rối',
  cheat: 'Gian lận, lộ vai',
  afk: 'Treo máy, phá ván',
  spam: 'Spam chat hoặc mic',
  name: 'Tên hoặc ảnh không phù hợp',
  other: 'Lý do khác',
});

export const achievementById = (id) => ACHIEVEMENTS.find((a) => a.id === id) ?? null;
