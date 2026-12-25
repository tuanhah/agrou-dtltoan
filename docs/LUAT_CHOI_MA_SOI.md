# Luật chơi Ma Sói (6–12 người)

Dựa trên luật chính thức *The Werewolves of Miller's Hollow: The Pact*, có chỉnh cho bản chơi online.
Chỗ nào khác luật gốc đều được đánh dấu **[Biến tấu]**.

## 1. Mục tiêu

| Phe | Thắng khi |
|---|---|
| Dân Làng | Toàn bộ Sói (kể cả Sói Trắng) đã chết |
| Ma Sói | Số Sói còn sống ≥ số người còn lại **[Biến tấu: luật gốc phải giết hết]** |
| Sói Trắng | Là người sống sót duy nhất. Đàn Sói thắng thì Sói Trắng vẫn thua |
| Cặp Đôi khác phe | Chỉ còn đúng hai người đó sống |
| Kẻ Thổi Sáo | Mọi người còn sống khác đều đã bị thôi miên |
| Thằng Ngố | Bị làng treo cổ (vai mượn từ các bản Ma Sói khác, không có trong The Pact) |

- Khi còn **Sói Trắng** hoặc **Cặp Đôi khác phe** sống, không áp dụng luật "Sói ≥ còn lại". Nếu không, hai phe này gần như không thể thắng.
- Tất cả cùng chết: **không ai thắng**.

## 2. Bộ bài đề xuất

Chủ phòng có thể dùng bảng này (Gợi ý theo số người) hoặc **tự chọn vai** khi tạo phòng: 1–5 Ma Sói, mỗi vai đặc biệt tối đa 1, Dân Làng tự lấp chỗ trống. Số Sói phải ít hơn một nửa số người. Bảng nằm trong `shared/roleDeck.mjs`.

| Số người | Sói | Vai đặc biệt | Dân | Dân thắng* |
|---|---|---|---|---|
| 6 | 1 | Tiên Tri, Bảo Vệ | 3 | 57–68% |
| 7 | 2 | Tiên Tri, Bảo Vệ, Phù Thủy | 2 | 37–45% (khó cho Dân) |
| 8 | 2 | Tiên Tri, Bảo Vệ, Phù Thủy, Thợ Săn | 2 | 47–55% |
| 9 | 2 | Tiên Tri, Bảo Vệ, Phù Thủy, Thợ Săn | 3 | 52–58% |
| 10 | 2 | Tiên Tri, Bảo Vệ, Phù Thủy, Thợ Săn, Già Làng | 3 | 48–53% |
| 11 | 2 | Tiên Tri, Bảo Vệ, Thợ Săn, Già Làng | 5 | 46–52% |
| 12 cổ điển | 3 | Tiên Tri, Bảo Vệ, Phù Thủy, Thợ Săn | 5 | 38–47% |
| 12 kịch tính (mặc định) | 2 + Sói Trắng | Tiên Tri, Bảo Vệ, Phù Thủy, Thợ Săn, Già Làng | 4 | 45–52% |

\* Mô phỏng 4.000 ván mỗi mức bằng engine của game, với bot đơn giản. Hai số ứng với làng ít tin và tin nhiều vào Tiên Tri.
Chỉ dùng để so các bộ bài với nhau; người thật biết nói dối nên tỷ lệ thật sẽ khác.

Muốn thêm vai:
- **Thần Tình Yêu, Cô Bé**: thay một Dân. Cô Bé phải dùng luật ở mục 4.
- **Kẻ Thổi Sáo hoặc Thằng Ngố**: chỉ thêm **một** trong hai, từ 10 người trở lên, thay một Dân.

## 3. Diễn biến một vòng

### Ban đêm: gọi theo đúng thứ tự
1. **Thần Tình Yêu** (chỉ Đêm 1), sau đó Cặp Đôi nhận ra nhau
2. **Tiên Tri**
3. **Bảo Vệ**
4. **Ma Sói** (Cô Bé có thể nhìn trộm lúc này)
5. **Sói Trắng** (chỉ đêm chẵn)
6. **Phù Thủy** (được báo nạn nhân của Sói)
7. **Kẻ Thổi Sáo**

### Ban ngày
1. **Bình minh**: công bố người chết, không nói nguyên nhân. Thợ Săn chết thì bắn ngay.
2. **Bầu Trưởng Làng**: chỉ Ngày 1, mặc định 30 giây. Mỗi người còn sống bầu 1 người, nhiều phiếu nhất thì thắng. Được tự bầu mình. Hòa thì bốc thăm; không ai bầu thì làng không có Trưởng Làng.
3. **Thảo luận**: mặc định 2 phút. Khi 2/3 số người còn sống (đang có mặt) bấm “Bỏ phiếu sớm” thì bỏ phiếu ngay.
4. **Bỏ phiếu**: 60 giây, được đổi phiếu và được tự bỏ phiếu cho mình. Làng không đợi phiếu của người mất kết nối quá 15 giây.
5. **Kết quả**: người nhiều phiếu nhất bị treo cổ. Hòa thì Trưởng Làng quyết định; không có Trưởng Làng thì không ai chết.

Người chết không được nói hay gợi ý cho người sống.

Ai bỏ ván lúc còn sống (rời phòng, hoặc mất kết nối hơn 60 giây tới lúc hết ván) thì không được tính thắng và không nhận xu.

## 4. Luật từng vai

**Phe Dân Làng**
- **Dân Làng**: không có kỹ năng, chỉ suy luận và bỏ phiếu.
- **Tiên Tri**: mỗi đêm soi 1 người, biết *Sói* hay *Không phải Sói*. Sói Trắng hiện là Sói. **[Biến tấu: luật gốc cho xem đúng lá bài]**
- **Bảo Vệ**: mỗi đêm che 1 người khỏi đàn Sói. Được tự che, không che cùng một người hai đêm liền. Không chặn thuốc độc, tiếng sáo hay đòn của Sói Trắng.
- **Phù Thủy**: 1 bình cứu (chỉ cho nạn nhân của Sói đêm đó) và 1 bình độc. Dùng được cho chính mình, và được dùng cả hai trong một đêm.
- **Thợ Săn**: bị Sói cắn, bị treo cổ hoặc chết theo người yêu thì được bắn 1 người. Chết vì thuốc độc thì **không** được bắn.
- **Thần Tình Yêu**: Đêm 1 ghép 2 người, có thể gồm chính mình. Một người chết, người kia chết theo. Hai người yêu nhau không được bỏ phiếu cho nhau.
- **Cô Bé** **[Biến tấu]**: mỗi đêm có thể nhìn trộm, nhận **2 cái tên, trong đó đúng 1 là Sói**. Có 25% bị bắt; khi đó Cô Bé **chết thay nạn nhân** của đêm, Bảo Vệ và Phù Thủy không cứu được.
- **Già Làng**: sống sót lần đầu bị Sói cắn, và làng không được báo chuyện này. Nếu chết vì treo cổ, thuốc độc hoặc đạn Thợ Săn, phe Dân mất toàn bộ kỹ năng.

**Phe Sói**
- **Ma Sói**: biết nhau, mỗi đêm chọn 1 nạn nhân không phải Sói. Không thống nhất (hòa phiếu) thì không ai bị cắn.
- **Sói Trắng**: đi săn cùng đàn. Đêm chẵn được giết thêm 1 Ma Sói.

**Phe riêng**
- **Kẻ Thổi Sáo**: mỗi đêm thôi miên 2 người, không chọn chính mình. Người bị thôi miên vẫn giữ vai và phe cũ.
- **Thằng Ngố**: thắng ngay khi bị treo cổ; chết kiểu khác thì thua.

**Trưởng Làng** (danh hiệu, không phải vai): phiếu tính 2, quyết định khi hòa. Khi chết thì chọn người kế nhiệm; không chọn thì làng không có Trưởng Làng.

## 5. Biến tấu tùy chọn

Người mới nên chơi luật thường trước. Chủ phòng bật từng mục trong thẻ **Luật chơi** của cài đặt phòng; mặc định tắt hết. **Chưa mô phỏng độ cân bằng** khi bật.

| Biến tấu | Cách chơi | Hợp khi |
|---|---|---|
| **Đêm đầu yên bình** | Đêm 1 Sói chỉ nhận mặt nhau, không cắn; Phù Thủy chưa dùng được thuốc độc, Cô Bé chưa nhìn trộm | Có người mới, tránh bị loại sớm |
| **Lời trăn trối** | Người bị treo cổ được nói 15 giây trước khi chết | Mọi nhóm |
| **Lật bài** | Công khai vai của người chết (đây là luật gốc) | Người mới, cần thêm manh mối |
| **Bầu lại khi hòa** | Hòa phiếu mà Trưởng Làng không quyết được thì bỏ phiếu lại một lần | Mọi nhóm |
| **Giấu số phiếu** | Chỉ thấy tổng phiếu khi hết giờ | Nhóm hay bầu theo số đông |
| **Lá bài làng** (chưa làm) | Từ Ngày 2, mỗi sáng rút 1 sự kiện bên dưới | Nhóm đã quen luật |

**Bộ Lá bài làng** (mỗi lá chỉ ra một lần):
1. **Sương mù**: hôm nay phiếu bị giấu đến khi công bố.
2. **Phiên tòa lại**: hòa phiếu thì bầu lại một lần giữa những người hòa.
3. **Ngày im lặng**: chỉ được chat chữ, không voice.
4. **Lửa trại gọi hồn**: các hồn ma cùng chọn 1 người còn sống để làng chú ý; không được giải thích.
5. **Trăng máu**: chỉ có tác dụng nếu đã có Sói chết. Đêm nay Bảo Vệ không che được ai.
6. **Bình yên**: hôm nay không bỏ phiếu, trời tối luôn.

## 6. Trạng thái trong game

Mục 1–4 đã có trong `src/werewolf/WerewolfServerEngine.ts`, kiểm bằng `tests/officialRules.test.ts`.

- Ván thật gọi vai theo thứ tự (`strictNightTurnOrder: true`). Riêng playground tắt để thử mọi vai cùng lúc; bật lại trong Role Lab.
- Mục 5: năm luật đầu nằm trong `shared/roomRules.mjs`, kiểm bằng `tests/roomRules.test.ts`. Lá bài làng **chưa làm**.
- Bầu Trưởng Làng chạy ở sáng Ngày 1 (`beginChiefElection`), dùng chung bảng phiếu ẩn danh, trong phòng thật lẫn ván với bot.

## Nguồn

- [Luật chính thức The Pact (Asmodee, PDF)](https://cdn.svc.asmodee.net/production-asmodeeca/uploads/2023/07/WerewolvesThePact_EN_Rules.pdf): luật từng vai, thứ tự gọi ở trang 24
- [Luật bản cơ bản (UltraBoardGames)](https://ultraboardgames.com/the-werewolves-of-millers-hollow/game-rules.php)
- [Số Sói theo số người (regles-du-jeu.net)](https://www.regles-du-jeu.net/regles-du-jeu-du-loup-garou/): 8–11 người có 2 Sói, 12–18 người có 3 Sói

## Thời gian cố định (ván chơi với bot)

Chủ phòng chỉnh được khi tạo phòng (đêm và lượt cuối 5–120 giây, thảo luận và bỏ phiếu 15–300 giây) hoặc sửa trong phòng khi chưa vào trận. Ba mức Nhanh, Mặc định, Dài và giới hạn nằm trong `shared/phaseTimings.mjs`.

| Lượt | Giây |
|---|---|
| Thần Tình Yêu (đêm 1) | 20 |
| Tiên Tri | 15 |
| Bảo Vệ | 15 |
| Ma Sói (và Cô Bé) | 25 |
| Sói Trắng (đêm chẵn) | 15 |
| Phù Thủy | 20 |
| Thổi Sáo | 15 |
| Bầu Trưởng Làng (Ngày 1) | 30 |
| Thảo luận | 120 |
| Bỏ phiếu | 60 |
| Thợ Săn / Trưởng Làng kế nhiệm | 15 |

Mọi vai đã chia đều được gọi đủ thời gian, kể cả khi người giữ vai đã chết, để không lộ ai đã chết là vai gì.
