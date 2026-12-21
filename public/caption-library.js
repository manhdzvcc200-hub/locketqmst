// Public caption presets matching the supplied reference.
// Source: https://locket.elingo.app/locket/caption-presets (2026-12-08).
const LEGACY_CAPTION_LIBRARY = Object.freeze([
  {
    "id": "star_sign_aries",
    "group": "Cung hoàng đạo",
    "emoji": "♈",
    "text": "Mùa Bạch Dương",
    "colors": [
      "#FF2400",
      "#FF5733"
    ],
    "backgroundStart": "#FF2400",
    "backgroundEnd": "#FF5733",
    "textColor": "#FFFFFF"
  },
  {
    "id": "star_sign_taurus",
    "group": "Cung hoàng đạo",
    "emoji": "♉",
    "text": "Mùa Kim Ngưu",
    "colors": [
      "#55BE55",
      "#228B22"
    ],
    "backgroundStart": "#55BE55",
    "backgroundEnd": "#228B22",
    "textColor": "#FFFFFF"
  },
  {
    "id": "star_sign_gemini",
    "group": "Cung hoàng đạo",
    "emoji": "♊",
    "text": "Mùa Song Tử",
    "colors": [
      "#FFFF00",
      "#FFED01"
    ],
    "backgroundStart": "#FFFF00",
    "backgroundEnd": "#FFED01",
    "textColor": "#875F02"
  },
  {
    "id": "star_sign_cancer",
    "group": "Cung hoàng đạo",
    "emoji": "♋",
    "text": "Mùa Cự Giải",
    "colors": [
      "#C0D0E5",
      "#B0C4DE"
    ],
    "backgroundStart": "#C0D0E5",
    "backgroundEnd": "#B0C4DE",
    "textColor": "#0A274C"
  },
  {
    "id": "star_sign_leo",
    "group": "Cung hoàng đạo",
    "emoji": "♌",
    "text": "Mùa Sư Tử",
    "colors": [
      "#FFD700",
      "#FFF01A"
    ],
    "backgroundStart": "#FFD700",
    "backgroundEnd": "#FFF01A",
    "textColor": "#392B03"
  },
  {
    "id": "star_sign_virgo",
    "group": "Cung hoàng đạo",
    "emoji": "♍",
    "text": "Mùa Xử Nữ",
    "colors": [
      "#808000",
      "#9E9E1E"
    ],
    "backgroundStart": "#808000",
    "backgroundEnd": "#9E9E1E",
    "textColor": "#FFFFFF"
  },
  {
    "id": "star_sign_libra",
    "group": "Cung hoàng đạo",
    "emoji": "♎",
    "text": "Mùa Thiên Bình",
    "colors": [
      "#FFB6C1",
      "#FFDDEA"
    ],
    "backgroundStart": "#FFB6C1",
    "backgroundEnd": "#FFDDEA",
    "textColor": "#A02D42"
  },
  {
    "id": "star_sign_scorpio",
    "group": "Cung hoàng đạo",
    "emoji": "♏",
    "text": "Mùa Bọ Cạp",
    "colors": [
      "#A23E48",
      "#5C1A1B"
    ],
    "backgroundStart": "#A23E48",
    "backgroundEnd": "#5C1A1B",
    "textColor": "#FFFFFF"
  },
  {
    "id": "star_sign_sagittarius",
    "group": "Cung hoàng đạo",
    "emoji": "♐",
    "text": "Mùa Nhân Mã",
    "colors": [
      "#E6B980",
      "#C77900"
    ],
    "backgroundStart": "#E6B980",
    "backgroundEnd": "#C77900",
    "textColor": "#FFFFFF"
  },
  {
    "id": "star_sign_capricorn",
    "group": "Cung hoàng đạo",
    "emoji": "♑",
    "text": "Mùa Ma Kết",
    "colors": [
      "#B0B0B0",
      "#4F4F4F"
    ],
    "backgroundStart": "#B0B0B0",
    "backgroundEnd": "#4F4F4F",
    "textColor": "#FFFFFF"
  },
  {
    "id": "star_sign_aquarius",
    "group": "Cung hoàng đạo",
    "emoji": "♒",
    "text": "Mùa Bảo Bình",
    "colors": [
      "#A0E7E5",
      "#0096C7"
    ],
    "backgroundStart": "#A0E7E5",
    "backgroundEnd": "#0096C7",
    "textColor": "#003178"
  },
  {
    "id": "star_sign_pisces",
    "group": "Cung hoàng đạo",
    "emoji": "♓",
    "text": "Mùa Song Ngư",
    "colors": [
      "#B5EAD7",
      "#5F9EA0"
    ],
    "backgroundStart": "#B5EAD7",
    "backgroundEnd": "#5F9EA0",
    "textColor": "#006B61"
  },
  {
    "id": "custom_4281443912454362723",
    "group": "In Love",
    "emoji": "😤",
    "text": "Dỗi rồi",
    "colors": [
      "#FF5F6D",
      "#FFC371"
    ],
    "backgroundStart": "#FF5F6D",
    "backgroundEnd": "#FFC371",
    "textColor": "#FFFFFF"
  },
  {
    "id": "custom_4278420056830692855",
    "group": "In Love",
    "emoji": "💭",
    "text": "Đang bận tương tư",
    "colors": [
      "#1A2980",
      "#26D0CE"
    ],
    "backgroundStart": "#1A2980",
    "backgroundEnd": "#26D0CE",
    "textColor": "#FFFFFF"
  },
  {
    "id": "custom_-5230082930652109611",
    "group": "In Love",
    "emoji": "📩",
    "text": "Rep tin nhắn đi",
    "colors": [
      "#F00000",
      "#DC281E"
    ],
    "backgroundStart": "#F00000",
    "backgroundEnd": "#DC281E",
    "textColor": "#FFFFFF"
  },
  {
    "id": "custom_-3194172128167113174",
    "group": "In Love",
    "emoji": "🐤",
    "text": "Mỏ hỗn nhưng tâm hiền",
    "colors": [
      "#FFB75E",
      "#ED8F03"
    ],
    "backgroundStart": "#FFB75E",
    "backgroundEnd": "#ED8F03",
    "textColor": "#FFFFFF"
  },
  {
    "id": "custom_951140262642706115",
    "group": "In Love",
    "emoji": "🫂",
    "text": "Muốn được ôm",
    "colors": [
      "#FF9A9E",
      "#FECFEF"
    ],
    "backgroundStart": "#FF9A9E",
    "backgroundEnd": "#FECFEF",
    "textColor": "#FFFFFF"
  },
  {
    "id": "custom_-2517074947356721928",
    "group": "In Love",
    "emoji": "🤏",
    "text": "Hơi bị nhớ",
    "colors": [
      "#A18CD1",
      "#FBC2EB"
    ],
    "backgroundStart": "#A18CD1",
    "backgroundEnd": "#FBC2EB",
    "textColor": "#FFFFFF"
  },
  {
    "id": "custom_8704346769822013791",
    "group": "In Love",
    "emoji": "🔥",
    "text": "Đang ghen",
    "colors": [
      "#F00000",
      "#DC281E"
    ],
    "backgroundStart": "#F00000",
    "backgroundEnd": "#DC281E",
    "textColor": "#FFFFFF"
  },
  {
    "id": "custom_-6322769402934766020",
    "group": "In Love",
    "emoji": "🌌",
    "text": "Ngủ ngon giấc mơ có em",
    "colors": [
      "#30CFD0",
      "#330867"
    ],
    "backgroundStart": "#30CFD0",
    "backgroundEnd": "#330867",
    "textColor": "#FFFFFF"
  },
  {
    "id": "em_nho_anhh",
    "group": "In Love",
    "emoji": "🥺",
    "text": "em nhớ anhh",
    "colors": [
      "#FF6B81",
      "#FF8E9E",
      "#FFB3C6"
    ],
    "backgroundStart": "#FF6B81",
    "backgroundEnd": "#FFB3C6",
    "textColor": "#8C1938"
  },
  {
    "id": "nho_anh_phien",
    "group": "In Love",
    "emoji": "🥺",
    "text": "nhớ anh tới mức hơi phiền",
    "colors": [
      "#F0B5CB",
      "#F6D0DF",
      "#DCCAF0"
    ],
    "backgroundStart": "#F0B5CB",
    "backgroundEnd": "#DCCAF0",
    "textColor": "#70445A"
  },
  {
    "id": "i_love_you",
    "group": "In Love",
    "emoji": "💗",
    "text": "i love you",
    "colors": [
      "#FF8FAB",
      "#FFC2D1",
      "#FFE5EC"
    ],
    "backgroundStart": "#FF8FAB",
    "backgroundEnd": "#FFE5EC",
    "textColor": "#8A304F"
  },
  {
    "id": "yeu_cuc_dang",
    "group": "In Love",
    "emoji": "🎀",
    "text": "yêu cục dàng",
    "colors": [
      "#F2B5C8",
      "#F8D5D9",
      "#F6E5D2"
    ],
    "backgroundStart": "#F2B5C8",
    "backgroundEnd": "#F6E5D2",
    "textColor": "#754454"
  },
  {
    "id": "yeu_emmm",
    "group": "In Love",
    "emoji": "💗",
    "text": "Yeu Emmm",
    "colors": [
      "#F2AFC6",
      "#F7C9D9",
      "#E5CFF4"
    ],
    "backgroundStart": "#F2AFC6",
    "backgroundEnd": "#E5CFF4",
    "textColor": "#70445C"
  },
  {
    "id": "yeu_anhhh",
    "group": "In Love",
    "emoji": "🫶",
    "text": "Yeu Anhhh",
    "colors": [
      "#B8C9F2",
      "#D5DDF8",
      "#E8CFF0"
    ],
    "backgroundStart": "#B8C9F2",
    "backgroundEnd": "#E8CFF0",
    "textColor": "#414C72"
  },
  {
    "id": "baby_love",
    "group": "In Love",
    "emoji": "🧸",
    "text": "Baby Love 💖",
    "colors": [
      "#FFB6C1",
      "#FF69B4",
      "#FF1493"
    ],
    "backgroundStart": "#FFB6C1",
    "backgroundEnd": "#FF1493",
    "textColor": "#FFFFFF"
  },
  {
    "id": "cho_hun_mieng",
    "group": "In Love",
    "emoji": "😘",
    "text": "cho hun miếng coi",
    "colors": [
      "#F3AFC7",
      "#F8D0D8",
      "#F4C9BB"
    ],
    "backgroundStart": "#F3AFC7",
    "backgroundEnd": "#F4C9BB",
    "textColor": "#754252"
  },
  {
    "id": "me_anh_me_ngu",
    "group": "In Love",
    "emoji": "💤",
    "text": "mê anh hơn mê ngủ",
    "colors": [
      "#C4C8EF",
      "#DED3F4",
      "#EBCDE4"
    ],
    "backgroundStart": "#C4C8EF",
    "backgroundEnd": "#EBCDE4",
    "textColor": "#4F4770"
  },
  {
    "id": "be_be_can_do",
    "group": "In Love",
    "emoji": "🎀",
    "text": "em bé cần được dỗ",
    "colors": [
      "#FF8FAB",
      "#FFC2D1",
      "#FFE5EC"
    ],
    "backgroundStart": "#FF8FAB",
    "backgroundEnd": "#FFE5EC",
    "textColor": "#812D4A"
  },
  {
    "id": "iu_thi_noi",
    "group": "In Love",
    "emoji": "🤭",
    "text": "iu thì nói, đừng có ngại",
    "colors": [
      "#FFD166",
      "#FFE8A3",
      "#FFF3D0"
    ],
    "backgroundStart": "#FFD166",
    "backgroundEnd": "#FFF3D0",
    "textColor": "#704510"
  },
  {
    "id": "iu_hong_thi_bao",
    "group": "In Love",
    "emoji": "🎀",
    "text": "iu hong thì bảo",
    "colors": [
      "#FF6B6B",
      "#FF9999",
      "#FFD1C9"
    ],
    "backgroundStart": "#FF6B6B",
    "backgroundEnd": "#FFD1C9",
    "textColor": "#812626"
  },
  {
    "id": "anh_thuong_em",
    "group": "In Love",
    "emoji": "🥹",
    "text": "anh có thương em thiệt hong",
    "colors": [
      "#A0C4FF",
      "#BDE0FE",
      "#DFF3FF"
    ],
    "backgroundStart": "#A0C4FF",
    "backgroundEnd": "#DFF3FF",
    "textColor": "#23466F"
  },
  {
    "id": "yeu_em_nhiem_vu",
    "group": "In Love",
    "emoji": "🫡",
    "text": "yêu em là nhiệm vụ cả đời",
    "colors": [
      "#B7E4C7",
      "#D8F3DC",
      "#F0FFF1"
    ],
    "backgroundStart": "#B7E4C7",
    "backgroundEnd": "#F0FFF1",
    "textColor": "#24563A"
  },
  {
    "id": "crush_nhin",
    "group": "In Love",
    "emoji": "🫠",
    "text": "crush nhìn em một cái là xong",
    "colors": [
      "#CDB4DB",
      "#E2CFEA",
      "#F3E5F5"
    ],
    "backgroundStart": "#CDB4DB",
    "backgroundEnd": "#F3E5F5",
    "textColor": "#593B68"
  },
  {
    "id": "ngoai_le_cua_em",
    "group": "In Love",
    "emoji": "🫶",
    "text": "anh là ngoại lệ của em",
    "colors": [
      "#80CBC4",
      "#B2DFDB",
      "#E0F2F1"
    ],
    "backgroundStart": "#80CBC4",
    "backgroundEnd": "#E0F2F1",
    "textColor": "#205953"
  },
  {
    "id": "minh_cuoi_nhau",
    "group": "In Love",
    "emoji": "💍",
    "text": "hông ấy mình cưới nhau đi",
    "colors": [
      "#F0B8CD",
      "#F7D4DF",
      "#E7C9EF"
    ],
    "backgroundStart": "#F0B8CD",
    "backgroundEnd": "#E7C9EF",
    "textColor": "#70465B"
  },
  {
    "id": "tuong_love_hoa_ra_lop",
    "group": "In Love",
    "emoji": "❤️🩹",
    "text": "Tưởng love hoá ra lốp",
    "colors": [
      "#C9184A",
      "#FF4D6D",
      "#FFB3C6"
    ],
    "backgroundStart": "#C9184A",
    "backgroundEnd": "#FFB3C6",
    "textColor": "#64152F"
  },
  // Original Vietnamese additions; curated locally.
  {"id": "local_today_sunny", "group": "Hôm nay", "emoji": "🌤️", "text": "Nay trời đẹp ghê", "colors": ["#FFE59D", "#FFD0A2"], "backgroundStart": "#FFE59D", "backgroundEnd": "#FFD0A2", "textColor": "#573913", "source": "local"},
  {"id": "local_today_late-morning", "group": "Hôm nay", "emoji": "🛌", "text": "Sáng nay dậy hơi muộn", "colors": ["#D6E8C8", "#AFD3B5"], "backgroundStart": "#D6E8C8", "backgroundEnd": "#AFD3B5", "textColor": "#284833", "source": "local"},
  {"id": "local_today_outfit", "group": "Hôm nay", "emoji": "🪞", "text": "Lên đồ rồi nè", "colors": ["#D3E9FF", "#E6E0FF"], "backgroundStart": "#D3E9FF", "backgroundEnd": "#E6E0FF", "textColor": "#364669", "source": "local"},
  {"id": "local_today_off-day", "group": "Hôm nay", "emoji": "🛋️", "text": "Hôm nay được nghỉ", "colors": ["#FFE59D", "#FFD0A2"], "backgroundStart": "#FFE59D", "backgroundEnd": "#FFD0A2", "textColor": "#573913", "source": "local"},
  {"id": "local_today_errand", "group": "Hôm nay", "emoji": "🛵", "text": "Ra ngoài một xíu", "colors": ["#D6E8C8", "#AFD3B5"], "backgroundStart": "#D6E8C8", "backgroundEnd": "#AFD3B5", "textColor": "#284833", "source": "local"},
  {"id": "local_today_at-home", "group": "Hôm nay", "emoji": "🏡", "text": "Ở nhà cũng vui", "colors": ["#D3E9FF", "#E6E0FF"], "backgroundStart": "#D3E9FF", "backgroundEnd": "#E6E0FF", "textColor": "#364669", "source": "local"},
  {"id": "local_today_small-win", "group": "Hôm nay", "emoji": "✅", "text": "Xong một việc rồi", "colors": ["#FFE59D", "#FFD0A2"], "backgroundStart": "#FFE59D", "backgroundEnd": "#FFD0A2", "textColor": "#573913", "source": "local"},
  {"id": "local_today_fresh-hair", "group": "Hôm nay", "emoji": "💇", "text": "Tóc mới nè", "colors": ["#D6E8C8", "#AFD3B5"], "backgroundStart": "#D6E8C8", "backgroundEnd": "#AFD3B5", "textColor": "#284833", "source": "local"},
  {"id": "local_today_laundry", "group": "Hôm nay", "emoji": "🧺", "text": "Nắng đẹp để giặt đồ", "colors": ["#D3E9FF", "#E6E0FF"], "backgroundStart": "#D3E9FF", "backgroundEnd": "#E6E0FF", "textColor": "#364669", "source": "local"},
  {"id": "local_today_home-again", "group": "Hôm nay", "emoji": "🔑", "text": "Về tới nhà rồi", "colors": ["#FFE59D", "#FFD0A2"], "backgroundStart": "#FFE59D", "backgroundEnd": "#FFD0A2", "textColor": "#573913", "source": "local"},
  {"id": "local_today_good-light", "group": "Hôm nay", "emoji": "🪟", "text": "Ánh sáng đẹp quá", "colors": ["#D6E8C8", "#AFD3B5"], "backgroundStart": "#D6E8C8", "backgroundEnd": "#AFD3B5", "textColor": "#284833", "source": "local"},
  {"id": "local_today_evening", "group": "Hôm nay", "emoji": "🌙", "text": "Tối nay ở nhà thôi", "colors": ["#D3E9FF", "#E6E0FF"], "backgroundStart": "#D3E9FF", "backgroundEnd": "#E6E0FF", "textColor": "#364669", "source": "local"},
  {"id": "local_mood_happy", "group": "Tâm trạng", "emoji": "😊", "text": "Nay vui hơn mọi ngày", "colors": ["#D9CFF0", "#EBCFE1"], "backgroundStart": "#D9CFF0", "backgroundEnd": "#EBCFE1", "textColor": "#574366", "source": "local"},
  {"id": "local_mood_low-battery", "group": "Tâm trạng", "emoji": "🪫", "text": "Hơi hết pin", "colors": ["#C9DEEA", "#A9C7DC"], "backgroundStart": "#C9DEEA", "backgroundEnd": "#A9C7DC", "textColor": "#29485C", "source": "local"},
  {"id": "local_mood_quiet", "group": "Tâm trạng", "emoji": "🎧", "text": "Muốn yên tĩnh một chút", "colors": ["#EEE1C7", "#E4C9B7"], "backgroundStart": "#EEE1C7", "backgroundEnd": "#E4C9B7", "textColor": "#61483B", "source": "local"},
  {"id": "local_mood_relief", "group": "Tâm trạng", "emoji": "😮‍💨", "text": "Nhẹ cả người", "colors": ["#D9CFF0", "#EBCFE1"], "backgroundStart": "#D9CFF0", "backgroundEnd": "#EBCFE1", "textColor": "#574366", "source": "local"},
  {"id": "local_mood_rainy", "group": "Tâm trạng", "emoji": "🌧️", "text": "Mưa làm mình buồn ngủ", "colors": ["#C9DEEA", "#A9C7DC"], "backgroundStart": "#C9DEEA", "backgroundEnd": "#A9C7DC", "textColor": "#29485C", "source": "local"},
  {"id": "local_mood_overthinking", "group": "Tâm trạng", "emoji": "💭", "text": "Nghĩ hơi nhiều rồi", "colors": ["#EEE1C7", "#E4C9B7"], "backgroundStart": "#EEE1C7", "backgroundEnd": "#E4C9B7", "textColor": "#61483B", "source": "local"},
  {"id": "local_mood_all-good", "group": "Tâm trạng", "emoji": "🍃", "text": "Mọi chuyện vẫn ổn", "colors": ["#D9CFF0", "#EBCFE1"], "backgroundStart": "#D9CFF0", "backgroundEnd": "#EBCFE1", "textColor": "#574366", "source": "local"},
  {"id": "local_mood_pause", "group": "Tâm trạng", "emoji": "☁️", "text": "Cho mình nghỉ một nhịp", "colors": ["#C9DEEA", "#A9C7DC"], "backgroundStart": "#C9DEEA", "backgroundEnd": "#A9C7DC", "textColor": "#29485C", "source": "local"},
  {"id": "local_mood_soft-day", "group": "Tâm trạng", "emoji": "🕯️", "text": "Hôm nay cần dịu dàng", "colors": ["#EEE1C7", "#E4C9B7"], "backgroundStart": "#EEE1C7", "backgroundEnd": "#E4C9B7", "textColor": "#61483B", "source": "local"},
  {"id": "local_mood_miss-home", "group": "Tâm trạng", "emoji": "🏠", "text": "Tự nhiên nhớ nhà", "colors": ["#D9CFF0", "#EBCFE1"], "backgroundStart": "#D9CFF0", "backgroundEnd": "#EBCFE1", "textColor": "#574366", "source": "local"},
  {"id": "local_mood_small-joy", "group": "Tâm trạng", "emoji": "🌼", "text": "Có chuyện vui nho nhỏ", "colors": ["#C9DEEA", "#A9C7DC"], "backgroundStart": "#C9DEEA", "backgroundEnd": "#A9C7DC", "textColor": "#29485C", "source": "local"},
  {"id": "local_mood_sleepy", "group": "Tâm trạng", "emoji": "🥱", "text": "Buồn ngủ thiệt sự", "colors": ["#EEE1C7", "#E4C9B7"], "backgroundStart": "#EEE1C7", "backgroundEnd": "#E4C9B7", "textColor": "#61483B", "source": "local"},
  {"id": "local_friends_group", "group": "Bạn bè", "emoji": "🫂", "text": "Hội này hơi ồn", "colors": ["#FFC1B0", "#FFDFB3"], "backgroundStart": "#FFC1B0", "backgroundEnd": "#FFDFB3", "textColor": "#663F31", "source": "local"},
  {"id": "local_friends_together", "group": "Bạn bè", "emoji": "📸", "text": "Lâu lâu mới đủ mặt", "colors": ["#BDDDF1", "#D2D8F5"], "backgroundStart": "#BDDDF1", "backgroundEnd": "#D2D8F5", "textColor": "#344D70", "source": "local"},
  {"id": "local_friends_laugh", "group": "Bạn bè", "emoji": "😂", "text": "Cười muốn xỉu", "colors": ["#D3E7BD", "#EEE7BC"], "backgroundStart": "#D3E7BD", "backgroundEnd": "#EEE7BC", "textColor": "#43522D", "source": "local"},
  {"id": "local_friends_besties", "group": "Bạn bè", "emoji": "🫶", "text": "Bạn tui đó", "colors": ["#FFC1B0", "#FFDFB3"], "backgroundStart": "#FFC1B0", "backgroundEnd": "#FFDFB3", "textColor": "#663F31", "source": "local"},
  {"id": "local_friends_tea", "group": "Bạn bè", "emoji": "🧋", "text": "Đi uống gì không", "colors": ["#BDDDF1", "#D2D8F5"], "backgroundStart": "#BDDDF1", "backgroundEnd": "#D2D8F5", "textColor": "#344D70", "source": "local"},
  {"id": "local_friends_same-table", "group": "Bạn bè", "emoji": "🍜", "text": "Lại chung một bàn", "colors": ["#D3E7BD", "#EEE7BC"], "backgroundStart": "#D3E7BD", "backgroundEnd": "#EEE7BC", "textColor": "#43522D", "source": "local"},
  {"id": "local_friends_one-more", "group": "Bạn bè", "emoji": "🤳", "text": "Thêm tấm nữa đi", "colors": ["#FFC1B0", "#FFDFB3"], "backgroundStart": "#FFC1B0", "backgroundEnd": "#FFDFB3", "textColor": "#663F31", "source": "local"},
  {"id": "local_friends_late-night", "group": "Bạn bè", "emoji": "🌙", "text": "Chuyện vẫn chưa hết", "colors": ["#BDDDF1", "#D2D8F5"], "backgroundStart": "#BDDDF1", "backgroundEnd": "#D2D8F5", "textColor": "#344D70", "source": "local"},
  {"id": "local_friends_waiting", "group": "Bạn bè", "emoji": "⏳", "text": "Đợi đứa cuối cùng", "colors": ["#D3E7BD", "#EEE7BC"], "backgroundStart": "#D3E7BD", "backgroundEnd": "#EEE7BC", "textColor": "#43522D", "source": "local"},
  {"id": "local_friends_reunion", "group": "Bạn bè", "emoji": "🎞️", "text": "Vẫn như hồi đó", "colors": ["#FFC1B0", "#FFDFB3"], "backgroundStart": "#FFC1B0", "backgroundEnd": "#FFDFB3", "textColor": "#663F31", "source": "local"},
  {"id": "local_friends_weekend", "group": "Bạn bè", "emoji": "🛵", "text": "Cuối tuần có kèo", "colors": ["#BDDDF1", "#D2D8F5"], "backgroundStart": "#BDDDF1", "backgroundEnd": "#D2D8F5", "textColor": "#344D70", "source": "local"},
  {"id": "local_friends_caught", "group": "Bạn bè", "emoji": "😏", "text": "Chụp lén bạn một tấm", "colors": ["#D3E7BD", "#EEE7BC"], "backgroundStart": "#D3E7BD", "backgroundEnd": "#EEE7BC", "textColor": "#43522D", "source": "local"},
  {"id": "local_food_first-bite", "group": "Đồ ăn", "emoji": "🥢", "text": "Ăn trước đã nha", "colors": ["#E8BF8F", "#F6DEBA"], "backgroundStart": "#E8BF8F", "backgroundEnd": "#F6DEBA", "textColor": "#573A25", "source": "local"},
  {"id": "local_food_coffee", "group": "Đồ ăn", "emoji": "☕", "text": "Cần một ly cà phê", "colors": ["#F5BBCB", "#F9D5D2"], "backgroundStart": "#F5BBCB", "backgroundEnd": "#F9D5D2", "textColor": "#72384D", "source": "local"},
  {"id": "local_food_noodles", "group": "Đồ ăn", "emoji": "🍜", "text": "Một tô là thấy ổn", "colors": ["#C8D69E", "#E2E8BF"], "backgroundStart": "#C8D69E", "backgroundEnd": "#E2E8BF", "textColor": "#3A4D24", "source": "local"},
  {"id": "local_food_dessert", "group": "Đồ ăn", "emoji": "🍰", "text": "Luôn có chỗ cho bánh", "colors": ["#E8BF8F", "#F6DEBA"], "backgroundStart": "#E8BF8F", "backgroundEnd": "#F6DEBA", "textColor": "#573A25", "source": "local"},
  {"id": "local_food_home-cooking", "group": "Đồ ăn", "emoji": "🍳", "text": "Bếp nhà hôm nay", "colors": ["#F5BBCB", "#F9D5D2"], "backgroundStart": "#F5BBCB", "backgroundEnd": "#F9D5D2", "textColor": "#72384D", "source": "local"},
  {"id": "local_food_milk-tea", "group": "Đồ ăn", "emoji": "🧋", "text": "Ly này ít đường", "colors": ["#C8D69E", "#E2E8BF"], "backgroundStart": "#C8D69E", "backgroundEnd": "#E2E8BF", "textColor": "#3A4D24", "source": "local"},
  {"id": "local_food_late-snack", "group": "Đồ ăn", "emoji": "🌮", "text": "Đói lúc nửa đêm", "colors": ["#E8BF8F", "#F6DEBA"], "backgroundStart": "#E8BF8F", "backgroundEnd": "#F6DEBA", "textColor": "#573A25", "source": "local"},
  {"id": "local_food_matcha", "group": "Đồ ăn", "emoji": "🍵", "text": "Nay chọn matcha", "colors": ["#F5BBCB", "#F9D5D2"], "backgroundStart": "#F5BBCB", "backgroundEnd": "#F9D5D2", "textColor": "#72384D", "source": "local"},
  {"id": "local_food_breakfast", "group": "Đồ ăn", "emoji": "🥐", "text": "Bữa sáng muộn", "colors": ["#C8D69E", "#E2E8BF"], "backgroundStart": "#C8D69E", "backgroundEnd": "#E2E8BF", "textColor": "#3A4D24", "source": "local"},
  {"id": "local_food_hotpot", "group": "Đồ ăn", "emoji": "🍲", "text": "Nồi này phải ăn chung", "colors": ["#E8BF8F", "#F6DEBA"], "backgroundStart": "#E8BF8F", "backgroundEnd": "#F6DEBA", "textColor": "#573A25", "source": "local"},
  {"id": "local_food_craving", "group": "Đồ ăn", "emoji": "🍟", "text": "Thèm thì ăn thôi", "colors": ["#F5BBCB", "#F9D5D2"], "backgroundStart": "#F5BBCB", "backgroundEnd": "#F9D5D2", "textColor": "#72384D", "source": "local"},
  {"id": "local_food_treat", "group": "Đồ ăn", "emoji": "🍨", "text": "Tự thưởng một chút", "colors": ["#C8D69E", "#E2E8BF"], "backgroundStart": "#C8D69E", "backgroundEnd": "#E2E8BF", "textColor": "#3A4D24", "source": "local"},
  {"id": "local_outing_on-the-way", "group": "Đi chơi", "emoji": "🛵", "text": "Đang trên đường nè", "colors": ["#A7E0D8", "#C7E9F0"], "backgroundStart": "#A7E0D8", "backgroundEnd": "#C7E9F0", "textColor": "#254F59", "source": "local"},
  {"id": "local_outing_sea", "group": "Đi chơi", "emoji": "🌊", "text": "Nghe tiếng biển thôi", "colors": ["#FFE3A0", "#F6C48B"], "backgroundStart": "#FFE3A0", "backgroundEnd": "#F6C48B", "textColor": "#62421E", "source": "local"},
  {"id": "local_outing_sunset", "group": "Đi chơi", "emoji": "🌅", "text": "Kịp ngắm hoàng hôn", "colors": ["#D2CAF1", "#F1CEE1"], "backgroundStart": "#D2CAF1", "backgroundEnd": "#F1CEE1", "textColor": "#584466", "source": "local"},
  {"id": "local_outing_walk", "group": "Đi chơi", "emoji": "👟", "text": "Đi bộ một vòng", "colors": ["#A7E0D8", "#C7E9F0"], "backgroundStart": "#A7E0D8", "backgroundEnd": "#C7E9F0", "textColor": "#254F59", "source": "local"},
  {"id": "local_outing_new-place", "group": "Đi chơi", "emoji": "📍", "text": "Vừa tìm được chỗ này", "colors": ["#FFE3A0", "#F6C48B"], "backgroundStart": "#FFE3A0", "backgroundEnd": "#F6C48B", "textColor": "#62421E", "source": "local"},
  {"id": "local_outing_no-plan", "group": "Đi chơi", "emoji": "🗺️", "text": "Nay đi không kế hoạch", "colors": ["#D2CAF1", "#F1CEE1"], "backgroundStart": "#D2CAF1", "backgroundEnd": "#F1CEE1", "textColor": "#584466", "source": "local"},
  {"id": "local_outing_ticket", "group": "Đi chơi", "emoji": "🎫", "text": "Vé đã trong tay", "colors": ["#A7E0D8", "#C7E9F0"], "backgroundStart": "#A7E0D8", "backgroundEnd": "#C7E9F0", "textColor": "#254F59", "source": "local"},
  {"id": "local_outing_window-seat", "group": "Đi chơi", "emoji": "🚆", "text": "Ngồi cạnh cửa sổ", "colors": ["#FFE3A0", "#F6C48B"], "backgroundStart": "#FFE3A0", "backgroundEnd": "#F6C48B", "textColor": "#62421E", "source": "local"},
  {"id": "local_outing_camp", "group": "Đi chơi", "emoji": "⛺", "text": "Tối nay ngủ ngoài trời", "colors": ["#D2CAF1", "#F1CEE1"], "backgroundStart": "#D2CAF1", "backgroundEnd": "#F1CEE1", "textColor": "#584466", "source": "local"},
  {"id": "local_outing_city-lights", "group": "Đi chơi", "emoji": "🌃", "text": "Phố lên đèn rồi", "colors": ["#A7E0D8", "#C7E9F0"], "backgroundStart": "#A7E0D8", "backgroundEnd": "#C7E9F0", "textColor": "#254F59", "source": "local"},
  {"id": "local_outing_weekend-trip", "group": "Đi chơi", "emoji": "🧳", "text": "Xách đồ đi thôi", "colors": ["#FFE3A0", "#F6C48B"], "backgroundStart": "#FFE3A0", "backgroundEnd": "#F6C48B", "textColor": "#62421E", "source": "local"},
  {"id": "local_outing_souvenir", "group": "Đi chơi", "emoji": "🎁", "text": "Mang chút kỷ niệm về", "colors": ["#D2CAF1", "#F1CEE1"], "backgroundStart": "#D2CAF1", "backgroundEnd": "#F1CEE1", "textColor": "#584466", "source": "local"},
  {"id": "local_flirt_notice-me", "group": "Thả thính", "emoji": "👀", "text": "Có ai đang nhìn không", "colors": ["#F6B8CB", "#F9D6DF"], "backgroundStart": "#F6B8CB", "backgroundEnd": "#F9D6DF", "textColor": "#743950", "source": "local"},
  {"id": "local_flirt_your-turn", "group": "Thả thính", "emoji": "💬", "text": "Tới lượt bạn nhắn đó", "colors": ["#D7C6F0", "#E8D8F4"], "backgroundStart": "#D7C6F0", "backgroundEnd": "#E8D8F4", "textColor": "#57416E", "source": "local"},
  {"id": "local_flirt_free-tonight", "group": "Thả thính", "emoji": "🌙", "text": "Tối nay bạn rảnh không", "colors": ["#F9D99D", "#FBEAC7"], "backgroundStart": "#F9D99D", "backgroundEnd": "#FBEAC7", "textColor": "#67451E", "source": "local"},
  {"id": "local_flirt_seat-saved", "group": "Thả thính", "emoji": "🪑", "text": "Chừa bạn một chỗ", "colors": ["#F6B8CB", "#F9D6DF"], "backgroundStart": "#F6B8CB", "backgroundEnd": "#F9D6DF", "textColor": "#743950", "source": "local"},
  {"id": "local_flirt_take-pic", "group": "Thả thính", "emoji": "📸", "text": "Thiếu người chụp giùm", "colors": ["#D7C6F0", "#E8D8F4"], "backgroundStart": "#D7C6F0", "backgroundEnd": "#E8D8F4", "textColor": "#57416E", "source": "local"},
  {"id": "local_flirt_just-you", "group": "Thả thính", "emoji": "🫣", "text": "Gửi riêng bạn xem", "colors": ["#F9D99D", "#FBEAC7"], "backgroundStart": "#F9D99D", "backgroundEnd": "#FBEAC7", "textColor": "#67451E", "source": "local"},
  {"id": "local_flirt_coffee-date", "group": "Thả thính", "emoji": "☕", "text": "Nợ nhau một buổi cà phê", "colors": ["#F6B8CB", "#F9D6DF"], "backgroundStart": "#F6B8CB", "backgroundEnd": "#F9D6DF", "textColor": "#743950", "source": "local"},
  {"id": "local_flirt_on-my-mind", "group": "Thả thính", "emoji": "💭", "text": "Bạn lại ở trong đầu rồi", "colors": ["#D7C6F0", "#E8D8F4"], "backgroundStart": "#D7C6F0", "backgroundEnd": "#E8D8F4", "textColor": "#57416E", "source": "local"},
  {"id": "local_flirt_closer", "group": "Thả thính", "emoji": "🤏", "text": "Ngồi gần thêm chút đi", "colors": ["#F9D99D", "#FBEAC7"], "backgroundStart": "#F9D99D", "backgroundEnd": "#FBEAC7", "textColor": "#67451E", "source": "local"},
  {"id": "local_flirt_reason", "group": "Thả thính", "emoji": "🌷", "text": "Tự nhiên muốn gặp bạn", "colors": ["#F6B8CB", "#F9D6DF"], "backgroundStart": "#F6B8CB", "backgroundEnd": "#F9D6DF", "textColor": "#743950", "source": "local"},
  {"id": "local_flirt_one-message", "group": "Thả thính", "emoji": "📱", "text": "Chờ đúng một tin nhắn", "colors": ["#D7C6F0", "#E8D8F4"], "backgroundStart": "#D7C6F0", "backgroundEnd": "#E8D8F4", "textColor": "#57416E", "source": "local"},
  {"id": "local_flirt_same-place", "group": "Thả thính", "emoji": "📍", "text": "Hôm nào mình tới đây nhé", "colors": ["#F9D99D", "#FBEAC7"], "backgroundStart": "#F9D99D", "backgroundEnd": "#FBEAC7", "textColor": "#67451E", "source": "local"},
  {"id": "local_work_clock-in", "group": "Học & làm", "emoji": "💻", "text": "Vào ca rồi nè", "colors": ["#C4DAED", "#DDE8F5"], "backgroundStart": "#C4DAED", "backgroundEnd": "#DDE8F5", "textColor": "#334D6A", "source": "local"},
  {"id": "local_work_deadline", "group": "Học & làm", "emoji": "⏰", "text": "Hẹn gặp sau deadline", "colors": ["#C7DFD4", "#DFEADF"], "backgroundStart": "#C7DFD4", "backgroundEnd": "#DFEADF", "textColor": "#315246", "source": "local"},
  {"id": "local_work_focus", "group": "Học & làm", "emoji": "🎧", "text": "Xin một giờ tập trung", "colors": ["#E9D7BB", "#F3E5CE"], "backgroundStart": "#E9D7BB", "backgroundEnd": "#F3E5CE", "textColor": "#5A4731", "source": "local"},
  {"id": "local_work_study", "group": "Học & làm", "emoji": "📚", "text": "Học thêm một chút", "colors": ["#C4DAED", "#DDE8F5"], "backgroundStart": "#C4DAED", "backgroundEnd": "#DDE8F5", "textColor": "#334D6A", "source": "local"},
  {"id": "local_work_break", "group": "Học & làm", "emoji": "☕", "text": "Nghỉ giải lao đã", "colors": ["#C7DFD4", "#DFEADF"], "backgroundStart": "#C7DFD4", "backgroundEnd": "#DFEADF", "textColor": "#315246", "source": "local"},
  {"id": "local_work_done", "group": "Học & làm", "emoji": "✅", "text": "Nộp bài rồi nha", "colors": ["#E9D7BB", "#F3E5CE"], "backgroundStart": "#E9D7BB", "backgroundEnd": "#F3E5CE", "textColor": "#5A4731", "source": "local"},
  {"id": "local_work_meeting", "group": "Học & làm", "emoji": "📝", "text": "Họp xong mới rep nhé", "colors": ["#C4DAED", "#DDE8F5"], "backgroundStart": "#C4DAED", "backgroundEnd": "#DDE8F5", "textColor": "#334D6A", "source": "local"},
  {"id": "local_work_library", "group": "Học & làm", "emoji": "📖", "text": "Góc quen ở thư viện", "colors": ["#C7DFD4", "#DFEADF"], "backgroundStart": "#C7DFD4", "backgroundEnd": "#DFEADF", "textColor": "#315246", "source": "local"},
  {"id": "local_work_long-day", "group": "Học & làm", "emoji": "🫠", "text": "Nay hơi nhiều việc", "colors": ["#E9D7BB", "#F3E5CE"], "backgroundStart": "#E9D7BB", "backgroundEnd": "#F3E5CE", "textColor": "#5A4731", "source": "local"},
  {"id": "local_work_friday", "group": "Học & làm", "emoji": "🎉", "text": "Đợi đúng giờ tan làm", "colors": ["#C4DAED", "#DDE8F5"], "backgroundStart": "#C4DAED", "backgroundEnd": "#DDE8F5", "textColor": "#334D6A", "source": "local"},
  {"id": "local_work_late-desk", "group": "Học & làm", "emoji": "💡", "text": "Bàn vẫn còn sáng", "colors": ["#C7DFD4", "#DFEADF"], "backgroundStart": "#C7DFD4", "backgroundEnd": "#DFEADF", "textColor": "#315246", "source": "local"},
  {"id": "local_work_progress", "group": "Học & làm", "emoji": "🌱", "text": "Làm được hơn hôm qua", "colors": ["#E9D7BB", "#F3E5CE"], "backgroundStart": "#E9D7BB", "backgroundEnd": "#F3E5CE", "textColor": "#5A4731", "source": "local"},
  {"id": "local_occasion_birthday", "group": "Dịp đặc biệt", "emoji": "🎂", "text": "Thêm một tuổi rồi", "colors": ["#F9DB92", "#F7C9A1"], "backgroundStart": "#F9DB92", "backgroundEnd": "#F7C9A1", "textColor": "#65421F", "source": "local"},
  {"id": "local_occasion_birthday-friend", "group": "Dịp đặc biệt", "emoji": "🥳", "text": "Hôm nay bạn là nhất", "colors": ["#F0BED3", "#E6CFF1"], "backgroundStart": "#F0BED3", "backgroundEnd": "#E6CFF1", "textColor": "#663D62", "source": "local"},
  {"id": "local_occasion_anniversary", "group": "Dịp đặc biệt", "emoji": "💌", "text": "Lại thêm một năm", "colors": ["#BEDFCF", "#E1E8BD"], "backgroundStart": "#BEDFCF", "backgroundEnd": "#E1E8BD", "textColor": "#34513C", "source": "local"},
  {"id": "local_occasion_graduation", "group": "Dịp đặc biệt", "emoji": "🎓", "text": "Ra trường rồi nè", "colors": ["#F9DB92", "#F7C9A1"], "backgroundStart": "#F9DB92", "backgroundEnd": "#F7C9A1", "textColor": "#65421F", "source": "local"},
  {"id": "local_occasion_new-year", "group": "Dịp đặc biệt", "emoji": "🎆", "text": "Năm mới, gặp nhau nhé", "colors": ["#F0BED3", "#E6CFF1"], "backgroundStart": "#F0BED3", "backgroundEnd": "#E6CFF1", "textColor": "#663D62", "source": "local"},
  {"id": "local_occasion_tet", "group": "Dịp đặc biệt", "emoji": "🧧", "text": "Tết này có mình ở đây", "colors": ["#BEDFCF", "#E1E8BD"], "backgroundStart": "#BEDFCF", "backgroundEnd": "#E1E8BD", "textColor": "#34513C", "source": "local"},
  {"id": "local_occasion_christmas", "group": "Dịp đặc biệt", "emoji": "🎄", "text": "Mùa đèn vàng đã tới", "colors": ["#F9DB92", "#F7C9A1"], "backgroundStart": "#F9DB92", "backgroundEnd": "#F7C9A1", "textColor": "#65421F", "source": "local"},
  {"id": "local_occasion_wedding", "group": "Dịp đặc biệt", "emoji": "💐", "text": "Hôm nay có tin vui", "colors": ["#F0BED3", "#E6CFF1"], "backgroundStart": "#F0BED3", "backgroundEnd": "#E6CFF1", "textColor": "#663D62", "source": "local"},
  {"id": "local_occasion_celebrate", "group": "Dịp đặc biệt", "emoji": "🥂", "text": "Cụng ly một cái", "colors": ["#BEDFCF", "#E1E8BD"], "backgroundStart": "#BEDFCF", "backgroundEnd": "#E1E8BD", "textColor": "#34513C", "source": "local"},
  {"id": "local_occasion_first-day", "group": "Dịp đặc biệt", "emoji": "🌟", "text": "Ngày đầu tiên nè", "colors": ["#F9DB92", "#F7C9A1"], "backgroundStart": "#F9DB92", "backgroundEnd": "#F7C9A1", "textColor": "#65421F", "source": "local"},
  {"id": "local_occasion_family-day", "group": "Dịp đặc biệt", "emoji": "🏡", "text": "Nhà mình đủ mặt", "colors": ["#F0BED3", "#E6CFF1"], "backgroundStart": "#F0BED3", "backgroundEnd": "#E6CFF1", "textColor": "#663D62", "source": "local"},
  {"id": "local_occasion_birthday-wish", "group": "Dịp đặc biệt", "emoji": "🕯️", "text": "Ước rồi, thổi nến thôi", "colors": ["#BEDFCF", "#E1E8BD"], "backgroundStart": "#BEDFCF", "backgroundEnd": "#E1E8BD", "textColor": "#34513C", "source": "local"}
].map(Object.freeze));

// Supplied locket_captions.json: 284 entries in 11 groups. Keep its exact text/colors.
// Matching labels keep their existing IDs; new colors supersede the old duplicate.
const VIDEO_CAPTION_LIBRARY = [
  {
    "id": "video_60508831ed7b3987",
    "group": "General",
    "emoji": "",
    "text": "Aa Văn bản",
    "colors": [
      "#2B2B2E",
      "#2B2B2E"
    ],
    "backgroundStart": "#2B2B2E",
    "backgroundEnd": "#2B2B2E",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12",
    "tool": "text"
  },
  {
    "id": "video_0c21268b4cf42bff",
    "group": "General",
    "emoji": "👍",
    "text": "Bình chọn",
    "colors": [
      "#4F6DF5",
      "#4F6DF5"
    ],
    "backgroundStart": "#4F6DF5",
    "backgroundEnd": "#4F6DF5",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12",
    "tool": "poll"
  },
  {
    "id": "video_0f0eabcb38b1a82f",
    "group": "General",
    "emoji": "🎨",
    "text": "Màu sắc",
    "colors": [
      "#2B2B2E",
      "#2B2B2E"
    ],
    "backgroundStart": "#2B2B2E",
    "backgroundEnd": "#2B2B2E",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12",
    "tool": "color"
  },
  {
    "id": "video_a8ca1b5bc1e3295d",
    "group": "General",
    "emoji": "⭐",
    "text": "Review",
    "colors": [
      "#2B2B2E",
      "#2B2B2E"
    ],
    "backgroundStart": "#2B2B2E",
    "backgroundEnd": "#2B2B2E",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12",
    "tool": "review"
  },
  {
    "id": "video_4a04bace833bcbd2",
    "group": "General",
    "emoji": "🎵",
    "text": "Đang phát",
    "colors": [
      "#2B2B2E",
      "#2B2B2E"
    ],
    "backgroundStart": "#2B2B2E",
    "backgroundEnd": "#2B2B2E",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12",
    "tool": "music"
  },
  {
    "id": "video_570a6bf53cca9a97",
    "group": "General",
    "emoji": "📍",
    "text": "Vị trí",
    "colors": [
      "#2B2B2E",
      "#2B2B2E"
    ],
    "backgroundStart": "#2B2B2E",
    "backgroundEnd": "#2B2B2E",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12",
    "tool": "location"
  },
  {
    "id": "video_930b0fff9b693d20",
    "group": "General",
    "emoji": "☀️",
    "text": "Thời tiết",
    "colors": [
      "#2980FF",
      "#2980FF"
    ],
    "backgroundStart": "#2980FF",
    "backgroundEnd": "#2980FF",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12",
    "tool": "weather"
  },
  {
    "id": "video_c55ab245e13debb2",
    "group": "General",
    "emoji": "🕒",
    "text": "3:45 CH",
    "colors": [
      "#2B2B2E",
      "#2B2B2E"
    ],
    "backgroundStart": "#2B2B2E",
    "backgroundEnd": "#2B2B2E",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12",
    "tool": "time"
  },
  {
    "id": "video_63004d19e3700d4c",
    "group": "General",
    "emoji": "🔥",
    "text": "14",
    "colors": [
      "#F7C948",
      "#F7C948"
    ],
    "backgroundStart": "#F7C948",
    "backgroundEnd": "#F7C948",
    "textColor": "#14110E",
    "style": "pill",
    "source": "user-video-2026-12-12",
    "tool": "streak"
  },
  {
    "id": "star_sign_sagittarius",
    "group": "General",
    "emoji": "♐",
    "text": "Mùa Nhân Mã",
    "colors": [
      "#A626AA",
      "#A626AA"
    ],
    "backgroundStart": "#A626AA",
    "backgroundEnd": "#A626AA",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12",
    "tool": "zodiac"
  },
  {
    "id": "video_00e3c0b97cf7e2fa",
    "group": "General",
    "emoji": "",
    "text": "❝ Trích dẫn",
    "colors": [
      "#FFFFFF",
      "#FFFFFF"
    ],
    "backgroundStart": "#FFFFFF",
    "backgroundEnd": "#FFFFFF",
    "textColor": "#14110E",
    "style": "pill",
    "source": "user-video-2026-12-12",
    "tool": "quote"
  },
  {
    "id": "video_8794194132d0590e",
    "group": "General",
    "emoji": "",
    "text": "CNN LIVE Tin nóng",
    "colors": [
      "#E50914",
      "#E50914"
    ],
    "backgroundStart": "#E50914",
    "backgroundEnd": "#E50914",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12",
    "tool": "news"
  },
  {
    "id": "video_025eb5ced096d51d",
    "group": "Holiday Caption",
    "emoji": "🎃",
    "text": "Halloween",
    "colors": [
      "#6E260E",
      "#6E260E"
    ],
    "backgroundStart": "#6E260E",
    "backgroundEnd": "#6E260E",
    "textColor": "#FF9E2C",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_c05cf51218978d44",
    "group": "Holiday Caption",
    "emoji": "🍂",
    "text": "Xin chào Mùa Thu",
    "colors": [
      "#E8A338",
      "#E8A338"
    ],
    "backgroundStart": "#E8A338",
    "backgroundEnd": "#E8A338",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_060043aabfc78fa6",
    "group": "Holiday Caption",
    "emoji": "🇺🇸",
    "text": "VOTE",
    "colors": [
      "#254E9B",
      "#254E9B"
    ],
    "backgroundStart": "#254E9B",
    "backgroundEnd": "#254E9B",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_01dc5fe34b0c3068",
    "group": "Holiday Caption",
    "emoji": "🗳️",
    "text": "I voted!",
    "colors": [
      "#D9E8F5",
      "#D9E8F5"
    ],
    "backgroundStart": "#D9E8F5",
    "backgroundEnd": "#D9E8F5",
    "textColor": "#1E3A5F",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_bedfc1e0bf535f73",
    "group": "Holiday Caption",
    "emoji": "🪔",
    "text": "Diwali",
    "colors": [
      "#F28500",
      "#F28500"
    ],
    "backgroundStart": "#F28500",
    "backgroundEnd": "#F28500",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_3cc505ea31e92696",
    "group": "Holiday Caption",
    "emoji": "🇺🇸",
    "text": "Thank You Veterans",
    "colors": [
      "#E9ECEF",
      "#E9ECEF"
    ],
    "backgroundStart": "#E9ECEF",
    "backgroundEnd": "#E9ECEF",
    "textColor": "#1D3557",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_f247c601333b61ec",
    "group": "Holiday Caption",
    "emoji": "🦃",
    "text": "Happy Thanksgiving!",
    "colors": [
      "#7F5539",
      "#7F5539"
    ],
    "backgroundStart": "#7F5539",
    "backgroundEnd": "#7F5539",
    "textColor": "#F5EBE0",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_069c56d89da61c46",
    "group": "Holiday Caption",
    "emoji": "🛍️",
    "text": "Black Friday",
    "colors": [
      "#1C1C1E",
      "#1C1C1E"
    ],
    "backgroundStart": "#1C1C1E",
    "backgroundEnd": "#1C1C1E",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_61089cb8c8ea37a9",
    "group": "Holiday Caption",
    "emoji": "🕎",
    "text": "Happy Hanukkah!",
    "colors": [
      "#1D4ED8",
      "#1D4ED8"
    ],
    "backgroundStart": "#1D4ED8",
    "backgroundEnd": "#1D4ED8",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_ca0e3db36d29fb09",
    "group": "Holiday Caption",
    "emoji": "",
    "text": "NO MEMORY LEFT BEHIND",
    "colors": [
      "#5B21B6",
      "#5B21B6"
    ],
    "backgroundStart": "#5B21B6",
    "backgroundEnd": "#5B21B6",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_061ca5b88a438a98",
    "group": "Decorative by Locket",
    "emoji": "",
    "text": "보고 싶어 🥺",
    "colors": [
      "#D8E2EC",
      "#D8E2EC"
    ],
    "backgroundStart": "#D8E2EC",
    "backgroundEnd": "#D8E2EC",
    "textColor": "#102A43",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_79760309be991266",
    "group": "Decorative by Locket",
    "emoji": "🪩",
    "text": "Party Time!",
    "colors": [
      "#6EE7B7",
      "#6EE7B7"
    ],
    "backgroundStart": "#6EE7B7",
    "backgroundEnd": "#6EE7B7",
    "textColor": "#064E3B",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_07fe222164d318e1",
    "group": "Decorative by Locket",
    "emoji": "🥵",
    "text": "Miss you",
    "colors": [
      "#EF4444",
      "#EF4444"
    ],
    "backgroundStart": "#EF4444",
    "backgroundEnd": "#EF4444",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_dff7d72c1e4f3faa",
    "group": "Decorative by Locket",
    "emoji": "🕶️",
    "text": "OOTD",
    "colors": [
      "#FFFFFF",
      "#FFFFFF"
    ],
    "backgroundStart": "#FFFFFF",
    "backgroundEnd": "#FFFFFF",
    "textColor": "#111827",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_fb860cfa7f1b5d77",
    "group": "Decorative by QMST",
    "emoji": "👥",
    "text": "QMSTORE",
    "colors": [
      "#8CE0C3",
      "#8CE0C3"
    ],
    "backgroundStart": "#8CE0C3",
    "backgroundEnd": "#8CE0C3",
    "textColor": "#0A3622",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_d04b77be7d7777fa",
    "group": "Decorative by QMST",
    "emoji": "🦮",
    "text": "Cu",
    "colors": [
      "#8F9E45",
      "#8F9E45"
    ],
    "backgroundStart": "#8F9E45",
    "backgroundEnd": "#8F9E45",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_12b56e3ec044c79a",
    "group": "Decorative by QMST",
    "emoji": "🐕",
    "text": "Tuất",
    "colors": [
      "#4A3219",
      "#4A3219"
    ],
    "backgroundStart": "#4A3219",
    "backgroundEnd": "#4A3219",
    "textColor": "#E6CCB2",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_29a069eb6d576cbd",
    "group": "Decorative by QMST",
    "emoji": "🐍",
    "text": "Snake Vibes",
    "colors": [
      "#2D6A4F",
      "#2D6A4F"
    ],
    "backgroundStart": "#2D6A4F",
    "backgroundEnd": "#2D6A4F",
    "textColor": "#D8F3DC",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_659ada6725422dee",
    "group": "Decorative by QMST",
    "emoji": "👻",
    "text": "dự án ma",
    "colors": [
      "#2B2D42",
      "#2B2D42"
    ],
    "backgroundStart": "#2B2D42",
    "backgroundEnd": "#2B2D42",
    "textColor": "#EDF2F4",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_976218fcb59bceee",
    "group": "Decorative by QMST",
    "emoji": "❤️",
    "text": "Tôi yêu Việt Nam",
    "colors": [
      "#D90429",
      "#D90429"
    ],
    "backgroundStart": "#D90429",
    "backgroundEnd": "#D90429",
    "textColor": "#FDE047",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_3e8e53966460fd6b",
    "group": "Decorative by QMST",
    "emoji": "🍀",
    "text": "Một ngày rất chill",
    "colors": [
      "#386641",
      "#386641"
    ],
    "backgroundStart": "#386641",
    "backgroundEnd": "#386641",
    "textColor": "#F2E8CF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_c047726d94fa3058",
    "group": "Decorative by QMST",
    "emoji": "",
    "text": "Người lạ",
    "colors": [
      "#1F2937",
      "#1F2937"
    ],
    "backgroundStart": "#1F2937",
    "backgroundEnd": "#1F2937",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_21cd6681dd708420",
    "group": "Decorative by QMST",
    "emoji": "",
    "text": "Mood: Chill",
    "colors": [
      "#831843",
      "#831843"
    ],
    "backgroundStart": "#831843",
    "backgroundEnd": "#831843",
    "textColor": "#FCE7F3",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "em_nho_anhh",
    "group": "Tình yêu & Thả thính",
    "emoji": "🥺",
    "text": "em nhớ anhh",
    "colors": [
      "#F48FB1",
      "#F48FB1"
    ],
    "backgroundStart": "#F48FB1",
    "backgroundEnd": "#F48FB1",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "nho_anh_phien",
    "group": "Tình yêu & Thả thính",
    "emoji": "🥺",
    "text": "nhớ anh tới mức hơi phiền",
    "colors": [
      "#F8BBD0",
      "#F8BBD0"
    ],
    "backgroundStart": "#F8BBD0",
    "backgroundEnd": "#F8BBD0",
    "textColor": "#4A1525",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "i_love_you",
    "group": "Tình yêu & Thả thính",
    "emoji": "💗",
    "text": "i love you",
    "colors": [
      "#F06292",
      "#F06292"
    ],
    "backgroundStart": "#F06292",
    "backgroundEnd": "#F06292",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_34fa216fd8fe99ae",
    "group": "Tình yêu & Thả thính",
    "emoji": "🎀",
    "text": "yêu cực dàng",
    "colors": [
      "#F8BBD0",
      "#F8BBD0"
    ],
    "backgroundStart": "#F8BBD0",
    "backgroundEnd": "#F8BBD0",
    "textColor": "#880E4F",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "yeu_emmm",
    "group": "Tình yêu & Thả thính",
    "emoji": "💗",
    "text": "Yeu Emmm",
    "colors": [
      "#EC407A",
      "#EC407A"
    ],
    "backgroundStart": "#EC407A",
    "backgroundEnd": "#EC407A",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "yeu_anhhh",
    "group": "Tình yêu & Thả thính",
    "emoji": "🫶",
    "text": "Yeu Anhhh",
    "colors": [
      "#F8BBD0",
      "#F8BBD0"
    ],
    "backgroundStart": "#F8BBD0",
    "backgroundEnd": "#F8BBD0",
    "textColor": "#4A1525",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "baby_love",
    "group": "Tình yêu & Thả thính",
    "emoji": "🧸",
    "text": "Baby Love 💖",
    "colors": [
      "#E91E63",
      "#E91E63"
    ],
    "backgroundStart": "#E91E63",
    "backgroundEnd": "#E91E63",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "custom_951140262642706115",
    "group": "Tình yêu & Thả thính",
    "emoji": "🫂",
    "text": "Muốn được ôm",
    "colors": [
      "#90CAF9",
      "#90CAF9"
    ],
    "backgroundStart": "#90CAF9",
    "backgroundEnd": "#90CAF9",
    "textColor": "#0D47A1",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "cho_hun_mieng",
    "group": "Tình yêu & Thả thính",
    "emoji": "😘",
    "text": "cho hun miếng coi",
    "colors": [
      "#F48FB1",
      "#F48FB1"
    ],
    "backgroundStart": "#F48FB1",
    "backgroundEnd": "#F48FB1",
    "textColor": "#4A1525",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "me_anh_me_ngu",
    "group": "Tình yêu & Thả thính",
    "emoji": "💤",
    "text": "mê anh hơn mê ngủ",
    "colors": [
      "#9FA8DA",
      "#9FA8DA"
    ],
    "backgroundStart": "#9FA8DA",
    "backgroundEnd": "#9FA8DA",
    "textColor": "#1A237E",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "be_be_can_do",
    "group": "Tình yêu & Thả thính",
    "emoji": "🎀",
    "text": "em bé cần được dỗ",
    "colors": [
      "#FFCCBC",
      "#FFCCBC"
    ],
    "backgroundStart": "#FFCCBC",
    "backgroundEnd": "#FFCCBC",
    "textColor": "#BF360C",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "iu_thi_noi",
    "group": "Tình yêu & Thả thính",
    "emoji": "🤭",
    "text": "iu thì nói, đừng có ngại",
    "colors": [
      "#FFE082",
      "#FFE082"
    ],
    "backgroundStart": "#FFE082",
    "backgroundEnd": "#FFE082",
    "textColor": "#5D4037",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "iu_hong_thi_bao",
    "group": "Tình yêu & Thả thính",
    "emoji": "🎀",
    "text": "iu hong thì bảo",
    "colors": [
      "#FF8A80",
      "#FF8A80"
    ],
    "backgroundStart": "#FF8A80",
    "backgroundEnd": "#FF8A80",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_05780f751c4aa85e",
    "group": "Tình yêu & Thả thính",
    "emoji": "🥺",
    "text": "anh có thương em thiệt hong",
    "colors": [
      "#90CAF9",
      "#90CAF9"
    ],
    "backgroundStart": "#90CAF9",
    "backgroundEnd": "#90CAF9",
    "textColor": "#0D47A1",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "yeu_em_nhiem_vu",
    "group": "Tình yêu & Thả thính",
    "emoji": "🫡",
    "text": "yêu em là nhiệm vụ cả đời",
    "colors": [
      "#FFF59D",
      "#FFF59D"
    ],
    "backgroundStart": "#FFF59D",
    "backgroundEnd": "#FFF59D",
    "textColor": "#5D4037",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_6bec25643acd9ccf",
    "group": "Tình yêu & Thả thính",
    "emoji": "🥴",
    "text": "crush nhìn em một cái là xong",
    "colors": [
      "#FFAB91",
      "#FFAB91"
    ],
    "backgroundStart": "#FFAB91",
    "backgroundEnd": "#FFAB91",
    "textColor": "#3E2723",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "ngoai_le_cua_em",
    "group": "Tình yêu & Thả thính",
    "emoji": "🫶",
    "text": "anh là ngoại lệ của em",
    "colors": [
      "#80DEEA",
      "#80DEEA"
    ],
    "backgroundStart": "#80DEEA",
    "backgroundEnd": "#80DEEA",
    "textColor": "#004D40",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "custom_4278420056830692855",
    "group": "Tình yêu & Thả thính",
    "emoji": "💭",
    "text": "Đang bận tương tư",
    "colors": [
      "#90CAF9",
      "#90CAF9"
    ],
    "backgroundStart": "#90CAF9",
    "backgroundEnd": "#90CAF9",
    "textColor": "#0D47A1",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_8e4e2e5dfb9133b1",
    "group": "Tình yêu & Thả thính",
    "emoji": "💘",
    "text": "Mắc bẫy tình yêu",
    "colors": [
      "#F48FB1",
      "#F48FB1"
    ],
    "backgroundStart": "#F48FB1",
    "backgroundEnd": "#F48FB1",
    "textColor": "#4A1525",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_9ec12ea741598c1f",
    "group": "Tình yêu & Thả thính",
    "emoji": "💍",
    "text": "hồng ấy mình cưới nhau đi",
    "colors": [
      "#E1BEE7",
      "#E1BEE7"
    ],
    "backgroundStart": "#E1BEE7",
    "backgroundEnd": "#E1BEE7",
    "textColor": "#4A148C",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_7b1714487e0b5515",
    "group": "Tình yêu & Thả thính",
    "emoji": "💍",
    "text": "Wedding Time!",
    "colors": [
      "#F8BBD0",
      "#F8BBD0"
    ],
    "backgroundStart": "#F8BBD0",
    "backgroundEnd": "#F8BBD0",
    "textColor": "#880E4F",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_6da56f0d7147f91a",
    "group": "Tình yêu & Thả thính",
    "emoji": "💞",
    "text": "Dating Time!",
    "colors": [
      "#F48FB1",
      "#F48FB1"
    ],
    "backgroundStart": "#F48FB1",
    "backgroundEnd": "#F48FB1",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_c1ba610b274debe5",
    "group": "Tình yêu & Thả thính",
    "emoji": "💔",
    "text": "Tưởng love hoá ra lốp",
    "colors": [
      "#EF5350",
      "#EF5350"
    ],
    "backgroundStart": "#EF5350",
    "backgroundEnd": "#EF5350",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_2c2da2e995f94781",
    "group": "Tình yêu & Thả thính",
    "emoji": "🇻🇳",
    "text": "Feeling Happy",
    "colors": [
      "#E57373",
      "#E57373"
    ],
    "backgroundStart": "#E57373",
    "backgroundEnd": "#E57373",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_a0784cf52c10ffe9",
    "group": "Tình yêu & Thả thính",
    "emoji": "🤎",
    "text": "Chờ anh chút thôi",
    "colors": [
      "#FFCCBC",
      "#FFCCBC"
    ],
    "backgroundStart": "#FFCCBC",
    "backgroundEnd": "#FFCCBC",
    "textColor": "#3E2723",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_907b7352feffad1a",
    "group": "Gen Z & Flex",
    "emoji": "🌷",
    "text": "Feeling Cute",
    "colors": [
      "#F48FB1",
      "#F48FB1"
    ],
    "backgroundStart": "#F48FB1",
    "backgroundEnd": "#F48FB1",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_4f70b8bb560f5f75",
    "group": "Gen Z & Flex",
    "emoji": "🎀",
    "text": "Cutie Pie 🌸",
    "colors": [
      "#F06292",
      "#F06292"
    ],
    "backgroundStart": "#F06292",
    "backgroundEnd": "#F06292",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_40f8b47c2a1e3c4d",
    "group": "Gen Z & Flex",
    "emoji": "🌸",
    "text": "Hello Kitty 🐱",
    "colors": [
      "#F8BBD0",
      "#F8BBD0"
    ],
    "backgroundStart": "#F8BBD0",
    "backgroundEnd": "#F8BBD0",
    "textColor": "#880E4F",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_3f81de05b98ad9cc",
    "group": "Gen Z & Flex",
    "emoji": "💗",
    "text": "ngoan xinh iu của ai đây",
    "colors": [
      "#F8BBD0",
      "#F8BBD0"
    ],
    "backgroundStart": "#F8BBD0",
    "backgroundEnd": "#F8BBD0",
    "textColor": "#4A1525",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_0f444b16fd7eaeed",
    "group": "Gen Z & Flex",
    "emoji": "✨",
    "text": "Xinh đẹp tuyệt vời",
    "colors": [
      "#7E57C2",
      "#7E57C2"
    ],
    "backgroundStart": "#7E57C2",
    "backgroundEnd": "#7E57C2",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_a10fecaa1d564515",
    "group": "Gen Z & Flex",
    "emoji": "✨",
    "text": "hôm nay cũng slay",
    "colors": [
      "#5C6BC0",
      "#5C6BC0"
    ],
    "backgroundStart": "#5C6BC0",
    "backgroundEnd": "#5C6BC0",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_1367181dddd32d47",
    "group": "Gen Z & Flex",
    "emoji": "🪄",
    "text": "Tinh hoa hội tụ",
    "colors": [
      "#FBC02D",
      "#FBC02D"
    ],
    "backgroundStart": "#FBC02D",
    "backgroundEnd": "#FBC02D",
    "textColor": "#212121",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_3d07a5efb9d56cc4",
    "group": "Gen Z & Flex",
    "emoji": "💅",
    "text": "Xinh gái ấn phím 1",
    "colors": [
      "#EC407A",
      "#EC407A"
    ],
    "backgroundStart": "#EC407A",
    "backgroundEnd": "#EC407A",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_20d85decd7fe1289",
    "group": "Gen Z & Flex",
    "emoji": "🎀",
    "text": "xinh là một loại tài năng",
    "colors": [
      "#F8BBD0",
      "#F8BBD0"
    ],
    "backgroundStart": "#F8BBD0",
    "backgroundEnd": "#F8BBD0",
    "textColor": "#4A1525",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_f54cce088ca34d9f",
    "group": "Gen Z & Flex",
    "emoji": "😎",
    "text": "Đẹp trai có gì sai",
    "colors": [
      "#FB8C00",
      "#FB8C00"
    ],
    "backgroundStart": "#FB8C00",
    "backgroundEnd": "#FB8C00",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_78c31bdae061805d",
    "group": "Gen Z & Flex",
    "emoji": "🪞",
    "text": "đẹp không cần lý do",
    "colors": [
      "#CE93D8",
      "#CE93D8"
    ],
    "backgroundStart": "#CE93D8",
    "backgroundEnd": "#CE93D8",
    "textColor": "#311B92",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_afe7a5fd015e8402",
    "group": "Gen Z & Flex",
    "emoji": "🪞",
    "text": "Cha này tự luyến ghê",
    "colors": [
      "#B39DDB",
      "#B39DDB"
    ],
    "backgroundStart": "#B39DDB",
    "backgroundEnd": "#B39DDB",
    "textColor": "#1A237E",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_21b5397375a1024a",
    "group": "Gen Z & Flex",
    "emoji": "🕶️",
    "text": "Phụ tình không phụ bản",
    "colors": [
      "#5E35B1",
      "#5E35B1"
    ],
    "backgroundStart": "#5E35B1",
    "backgroundEnd": "#5E35B1",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_2f97318a48802d12",
    "group": "Gen Z & Flex",
    "emoji": "🎬",
    "text": "main character của cuộc đời mình",
    "colors": [
      "#B39DDB",
      "#B39DDB"
    ],
    "backgroundStart": "#B39DDB",
    "backgroundEnd": "#B39DDB",
    "textColor": "#1A237E",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_f18755a022e59674",
    "group": "Gen Z & Flex",
    "emoji": "🛸",
    "text": "vibe này ko phải ai cũng có",
    "colors": [
      "#4DD0E1",
      "#4DD0E1"
    ],
    "backgroundStart": "#4DD0E1",
    "backgroundEnd": "#4DD0E1",
    "textColor": "#004D40",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_b0bc9aba12851579",
    "group": "Gen Z & Flex",
    "emoji": "😎",
    "text": "không hoàn hảo nhưng có khí chất",
    "colors": [
      "#FBC02D",
      "#FBC02D"
    ],
    "backgroundStart": "#FBC02D",
    "backgroundEnd": "#FBC02D",
    "textColor": "#212121",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_156e35f3a4b69305",
    "group": "Gen Z & Flex",
    "emoji": "🐉",
    "text": "siêu cấp bá khí",
    "colors": [
      "#D32F2F",
      "#D32F2F"
    ],
    "backgroundStart": "#D32F2F",
    "backgroundEnd": "#D32F2F",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_0727865f2d0ff715",
    "group": "Gen Z & Flex",
    "emoji": "💥",
    "text": "Bùng nổ",
    "colors": [
      "#FF7043",
      "#FF7043"
    ],
    "backgroundStart": "#FF7043",
    "backgroundEnd": "#FF7043",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_2c347313f0a85ddb",
    "group": "Gen Z & Flex",
    "emoji": "😎",
    "text": "bá khí ngang ngược",
    "colors": [
      "#64B5F6",
      "#64B5F6"
    ],
    "backgroundStart": "#64B5F6",
    "backgroundEnd": "#64B5F6",
    "textColor": "#0D47A1",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_259064b1de6280dc",
    "group": "Gen Z & Flex",
    "emoji": "🔥",
    "text": "Đủ bá khí chưa?",
    "colors": [
      "#8D6E63",
      "#8D6E63"
    ],
    "backgroundStart": "#8D6E63",
    "backgroundEnd": "#8D6E63",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_d6a7cab69fda06b8",
    "group": "Gen Z & Flex",
    "emoji": "🥬",
    "text": "oách xà lách",
    "colors": [
      "#43A047",
      "#43A047"
    ],
    "backgroundStart": "#43A047",
    "backgroundEnd": "#43A047",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_e604e6156b181306",
    "group": "Gen Z & Flex",
    "emoji": "🚀",
    "text": "Cũng cứng đi",
    "colors": [
      "#EF5350",
      "#EF5350"
    ],
    "backgroundStart": "#EF5350",
    "backgroundEnd": "#EF5350",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_968394b4c9c452f9",
    "group": "Gen Z & Flex",
    "emoji": "🕶️",
    "text": "Ra đường nể mỗi anh",
    "colors": [
      "#CFD8DC",
      "#CFD8DC"
    ],
    "backgroundStart": "#CFD8DC",
    "backgroundEnd": "#CFD8DC",
    "textColor": "#263238",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_c4cfc8dc245730d8",
    "group": "Gen Z & Flex",
    "emoji": "👌",
    "text": "Nhìn là biết uy tín",
    "colors": [
      "#FFB300",
      "#FFB300"
    ],
    "backgroundStart": "#FFB300",
    "backgroundEnd": "#FFB300",
    "textColor": "#212121",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_548ef7d4459f6a3d",
    "group": "Gen Z & Flex",
    "emoji": "💎",
    "text": "Flex đến hơi thở cuối",
    "colors": [
      "#26A69A",
      "#26A69A"
    ],
    "backgroundStart": "#26A69A",
    "backgroundEnd": "#26A69A",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_8f4121f92424fc1b",
    "group": "Gen Z & Flex",
    "emoji": "😎",
    "text": "tui không hơn thua, tui hơn hẳn",
    "colors": [
      "#E53935",
      "#E53935"
    ],
    "backgroundStart": "#E53935",
    "backgroundEnd": "#E53935",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_6d63ed0af6ba1341",
    "group": "Gen Z & Flex",
    "emoji": "🫶",
    "text": "tui không hơn ai, tui hơn hôm qua",
    "colors": [
      "#D7CCC8",
      "#D7CCC8"
    ],
    "backgroundStart": "#D7CCC8",
    "backgroundEnd": "#D7CCC8",
    "textColor": "#3E2723",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_cc698454105ae9b7",
    "group": "Gen Z & Flex",
    "emoji": "💅",
    "text": "không phải gu của tất cả, may quá",
    "colors": [
      "#EF9A9A",
      "#EF9A9A"
    ],
    "backgroundStart": "#EF9A9A",
    "backgroundEnd": "#EF9A9A",
    "textColor": "#4A1525",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_30e181d642c741ae",
    "group": "Gen Z & Flex",
    "emoji": "💅",
    "text": "ủa tưởng mình quan trọng lắm à",
    "colors": [
      "#7E57C2",
      "#7E57C2"
    ],
    "backgroundStart": "#7E57C2",
    "backgroundEnd": "#7E57C2",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_780505eb1fffcd20",
    "group": "Gen Z & Flex",
    "emoji": "🙄",
    "text": "cái nết kỳ ghê",
    "colors": [
      "#FFF59D",
      "#FFF59D"
    ],
    "backgroundStart": "#FFF59D",
    "backgroundEnd": "#FFF59D",
    "textColor": "#4E342E",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_88064456ae8dd2c9",
    "group": "Gen Z & Flex",
    "emoji": "😒",
    "text": "ghét đứa kia ghê 😒",
    "colors": [
      "#8D6E63",
      "#8D6E63"
    ],
    "backgroundStart": "#8D6E63",
    "backgroundEnd": "#8D6E63",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_02d208db612b0536",
    "group": "Gen Z & Flex",
    "emoji": "😒",
    "text": "không ghét, chỉ không ưa",
    "colors": [
      "#FFB74D",
      "#FFB74D"
    ],
    "backgroundStart": "#FFB74D",
    "backgroundEnd": "#FFB74D",
    "textColor": "#3E2723",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_9cc543db4e31d139",
    "group": "Gen Z & Flex",
    "emoji": "😎",
    "text": "Tôi sống thế đấy",
    "colors": [
      "#90A4AE",
      "#90A4AE"
    ],
    "backgroundStart": "#90A4AE",
    "backgroundEnd": "#90A4AE",
    "textColor": "#102027",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_25a9426091892eb0",
    "group": "Gen Z & Flex",
    "emoji": "👎",
    "text": "Chê mạnh",
    "colors": [
      "#FF7043",
      "#FF7043"
    ],
    "backgroundStart": "#FF7043",
    "backgroundEnd": "#FF7043",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_242104c5615ee9e2",
    "group": "Gen Z & Flex",
    "emoji": "🎀",
    "text": "Chưa đủ wow",
    "colors": [
      "#F8BBD0",
      "#F8BBD0"
    ],
    "backgroundStart": "#F8BBD0",
    "backgroundEnd": "#F8BBD0",
    "textColor": "#880E4F",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_b19b73491559b968",
    "group": "Gen Z & Flex",
    "emoji": "💅",
    "text": "rồi lết luôn",
    "colors": [
      "#AB47BC",
      "#AB47BC"
    ],
    "backgroundStart": "#AB47BC",
    "backgroundEnd": "#AB47BC",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_11b8098bbfc00bd8",
    "group": "Gen Z & Flex",
    "emoji": "🌈",
    "text": "rồi gay luôn",
    "colors": [
      "#4FC3F7",
      "#4FC3F7"
    ],
    "backgroundStart": "#4FC3F7",
    "backgroundEnd": "#4FC3F7",
    "textColor": "#01579B",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_3379e9655ac76cc2",
    "group": "Gen Z & Flex",
    "emoji": "🔴",
    "text": "ĐANG TRỰC TIẾP",
    "colors": [
      "#212121",
      "#212121"
    ],
    "backgroundStart": "#212121",
    "backgroundEnd": "#212121",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_aa781b3b768022e1",
    "group": "Gen Z & Flex",
    "emoji": "🚀",
    "text": "ae sẵn sàn",
    "colors": [
      "#B3E5FC",
      "#B3E5FC"
    ],
    "backgroundStart": "#B3E5FC",
    "backgroundEnd": "#B3E5FC",
    "textColor": "#01579B",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_46e907cf448f1b4f",
    "group": "Gen Z & Flex",
    "emoji": "✈️",
    "text": "ae tao ma cao",
    "colors": [
      "#BBDEFB",
      "#BBDEFB"
    ],
    "backgroundStart": "#BBDEFB",
    "backgroundEnd": "#BBDEFB",
    "textColor": "#0D47A1",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_07937d738423a3cf",
    "group": "Gen Z & Flex",
    "emoji": "🎉",
    "text": "quậy rửa fen",
    "colors": [
      "#C8E6C9",
      "#C8E6C9"
    ],
    "backgroundStart": "#C8E6C9",
    "backgroundEnd": "#C8E6C9",
    "textColor": "#1B5E20",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_c7722d3bfcd58faf",
    "group": "Gen Z & Flex",
    "emoji": "👀",
    "text": "cũng fomo theo =))",
    "colors": [
      "#E1BEE7",
      "#E1BEE7"
    ],
    "backgroundStart": "#E1BEE7",
    "backgroundEnd": "#E1BEE7",
    "textColor": "#4A148C",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_fe2b2f284133d0e5",
    "group": "Gen Z & Flex",
    "emoji": "💡",
    "text": "thế mà lại hay",
    "colors": [
      "#D1C4E9",
      "#D1C4E9"
    ],
    "backgroundStart": "#D1C4E9",
    "backgroundEnd": "#D1C4E9",
    "textColor": "#311B92",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_882dd02f7e4e8d19",
    "group": "Gen Z & Flex",
    "emoji": "🏆",
    "text": "10 điểm không có nhưng",
    "colors": [
      "#FFE082",
      "#FFE082"
    ],
    "backgroundStart": "#FFE082",
    "backgroundEnd": "#FFE082",
    "textColor": "#4E342E",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_7f3b6ec8c34324a7",
    "group": "Gen Z & Flex",
    "emoji": "👑",
    "text": "có tài ghê, tài lanh",
    "colors": [
      "#FFCCBC",
      "#FFCCBC"
    ],
    "backgroundStart": "#FFCCBC",
    "backgroundEnd": "#FFCCBC",
    "textColor": "#3E2723",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_4d778b65acb83529",
    "group": "Gen Z & Flex",
    "emoji": "🔘",
    "text": "nói ít thôi, làm nhiều lên",
    "colors": [
      "#CFD8DC",
      "#CFD8DC"
    ],
    "backgroundStart": "#CFD8DC",
    "backgroundEnd": "#CFD8DC",
    "textColor": "#263238",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_6c43c333a0f13fea",
    "group": "Gen Z & Flex",
    "emoji": "🍃",
    "text": "quyết k để mất chuỗi :))",
    "colors": [
      "#A5D6A7",
      "#A5D6A7"
    ],
    "backgroundStart": "#A5D6A7",
    "backgroundEnd": "#A5D6A7",
    "textColor": "#1B5E20",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_013b89d07b3eba5e",
    "group": "Gen Z & Flex",
    "emoji": "📉",
    "text": "trừ điểm aura",
    "colors": [
      "#D1C4E9",
      "#D1C4E9"
    ],
    "backgroundStart": "#D1C4E9",
    "backgroundEnd": "#D1C4E9",
    "textColor": "#311B92",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_ce7d3cad46be4848",
    "group": "Meme & Xà lơ",
    "emoji": "😂",
    "text": "Cười vcl m ơi",
    "colors": [
      "#FDD835",
      "#FDD835"
    ],
    "backgroundStart": "#FDD835",
    "backgroundEnd": "#FDD835",
    "textColor": "#212121",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_4d50c55ad4f849ba",
    "group": "Meme & Xà lơ",
    "emoji": "😎",
    "text": "Cười xỉu",
    "colors": [
      "#FFE082",
      "#FFE082"
    ],
    "backgroundStart": "#FFE082",
    "backgroundEnd": "#FFE082",
    "textColor": "#4E342E",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_884bfcb5ca905dfd",
    "group": "Meme & Xà lơ",
    "emoji": "🤡",
    "text": "Luôn vui tươi",
    "colors": [
      "#4FC3F7",
      "#4FC3F7"
    ],
    "backgroundStart": "#4FC3F7",
    "backgroundEnd": "#4FC3F7",
    "textColor": "#01579B",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_351c99f1696ceb4b",
    "group": "Meme & Xà lơ",
    "emoji": "😱",
    "text": "Nấu xói",
    "colors": [
      "#DCE775",
      "#DCE775"
    ],
    "backgroundStart": "#DCE775",
    "backgroundEnd": "#DCE775",
    "textColor": "#33691E",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_1c29ddcb2461d725",
    "group": "Meme & Xà lơ",
    "emoji": "🍂",
    "text": "côn viên lá làn",
    "colors": [
      "#FFCC80",
      "#FFCC80"
    ],
    "backgroundStart": "#FFCC80",
    "backgroundEnd": "#FFCC80",
    "textColor": "#4E342E",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_33503380625b415c",
    "group": "Meme & Xà lơ",
    "emoji": "🪳",
    "text": "gián đáng iu hong",
    "colors": [
      "#C5E1A5",
      "#C5E1A5"
    ],
    "backgroundStart": "#C5E1A5",
    "backgroundEnd": "#C5E1A5",
    "textColor": "#1B5E20",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_249869b9007027e7",
    "group": "Meme & Xà lơ",
    "emoji": "🎀",
    "text": "ầm chà húi, bà chà hớm",
    "colors": [
      "#F8BBD0",
      "#F8BBD0"
    ],
    "backgroundStart": "#F8BBD0",
    "backgroundEnd": "#F8BBD0",
    "textColor": "#4A1525",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_0dcf87d829fd4b35",
    "group": "Meme & Xà lơ",
    "emoji": "🍿",
    "text": "Hóng drama",
    "colors": [
      "#D81B60",
      "#D81B60"
    ],
    "backgroundStart": "#D81B60",
    "backgroundEnd": "#D81B60",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_af3d26b45c356fef",
    "group": "Meme & Xà lơ",
    "emoji": "🍿",
    "text": "Kể chuyện nghe chơi",
    "colors": [
      "#FBC02D",
      "#FBC02D"
    ],
    "backgroundStart": "#FBC02D",
    "backgroundEnd": "#FBC02D",
    "textColor": "#212121",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_3a3cb9c53c6887b2",
    "group": "Meme & Xà lơ",
    "emoji": "🍿",
    "text": "thân ai nấy lo, drama ai nấy hóng",
    "colors": [
      "#FFAB91",
      "#FFAB91"
    ],
    "backgroundStart": "#FFAB91",
    "backgroundEnd": "#FFAB91",
    "textColor": "#3E2723",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_347d48f66e6a3479",
    "group": "Meme & Xà lơ",
    "emoji": "📺",
    "text": "Check VAR liền",
    "colors": [
      "#00897B",
      "#00897B"
    ],
    "backgroundStart": "#00897B",
    "backgroundEnd": "#00897B",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_7ca8219def28918b",
    "group": "Meme & Xà lơ",
    "emoji": "🚨",
    "text": "Có biến có biến",
    "colors": [
      "#E53935",
      "#E53935"
    ],
    "backgroundStart": "#E53935",
    "backgroundEnd": "#E53935",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_f0062cd69f17b688",
    "group": "Meme & Xà lơ",
    "emoji": "🚨",
    "text": "sơ hở là báo",
    "colors": [
      "#EF9A9A",
      "#EF9A9A"
    ],
    "backgroundStart": "#EF9A9A",
    "backgroundEnd": "#EF9A9A",
    "textColor": "#4A1525",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_afaf65bf8cab21d8",
    "group": "Meme & Xà lơ",
    "emoji": "🚨",
    "text": "bớt báo giùm cái",
    "colors": [
      "#FF8A65",
      "#FF8A65"
    ],
    "backgroundStart": "#FF8A65",
    "backgroundEnd": "#FF8A65",
    "textColor": "#3E2723",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_ade00ae1ac147139",
    "group": "Meme & Xà lơ",
    "emoji": "🏃",
    "text": "ai sợ thì đi về",
    "colors": [
      "#D84315",
      "#D84315"
    ],
    "backgroundStart": "#D84315",
    "backgroundEnd": "#D84315",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_704bbcbb81440f85",
    "group": "Meme & Xà lơ",
    "emoji": "",
    "text": "🏃💨 Chạy ngay đi",
    "colors": [
      "#E53935",
      "#E53935"
    ],
    "backgroundStart": "#E53935",
    "backgroundEnd": "#E53935",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_1946f70ccdbd24db",
    "group": "Meme & Xà lơ",
    "emoji": "",
    "text": "🙏😰 lên chùa không biết lạy ai",
    "colors": [
      "#FFF59D",
      "#FFF59D"
    ],
    "backgroundStart": "#FFF59D",
    "backgroundEnd": "#FFF59D",
    "textColor": "#4E342E",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_6dfcbcac2d2b522a",
    "group": "Meme & Xà lơ",
    "emoji": "🥊",
    "text": "đấm nhau không",
    "colors": [
      "#D84315",
      "#D84315"
    ],
    "backgroundStart": "#D84315",
    "backgroundEnd": "#D84315",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_80a2a43859d87488",
    "group": "Meme & Xà lơ",
    "emoji": "🗡️",
    "text": "Hảo hán",
    "colors": [
      "#C62828",
      "#C62828"
    ],
    "backgroundStart": "#C62828",
    "backgroundEnd": "#C62828",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_9ac72ebf5795f642",
    "group": "Meme & Xà lơ",
    "emoji": "🪷",
    "text": "Mong tòa hoa sen thấy cảnh này",
    "colors": [
      "#455A64",
      "#455A64"
    ],
    "backgroundStart": "#455A64",
    "backgroundEnd": "#455A64",
    "textColor": "#ECEFF1",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_617fbb8fbfc4e874",
    "group": "Meme & Xà lơ",
    "emoji": "🧶",
    "text": "còn cái nịt",
    "colors": [
      "#FF8A65",
      "#FF8A65"
    ],
    "backgroundStart": "#FF8A65",
    "backgroundEnd": "#FF8A65",
    "textColor": "#3E2723",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_34f55afd4830cb42",
    "group": "Meme & Xà lơ",
    "emoji": "🌚",
    "text": "Mình là lốp",
    "colors": [
      "#37474F",
      "#37474F"
    ],
    "backgroundStart": "#37474F",
    "backgroundEnd": "#37474F",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_2ec301c27dbf0fb7",
    "group": "Meme & Xà lơ",
    "emoji": "🙄",
    "text": "Hay ra dẻ quá à!",
    "colors": [
      "#FDD835",
      "#FDD835"
    ],
    "backgroundStart": "#FDD835",
    "backgroundEnd": "#FDD835",
    "textColor": "#212121",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_0cb9d9f3061caf05",
    "group": "Meme & Xà lơ",
    "emoji": "😭",
    "text": "Mắc cỡ quá hai ơi",
    "colors": [
      "#F48FB1",
      "#F48FB1"
    ],
    "backgroundStart": "#F48FB1",
    "backgroundEnd": "#F48FB1",
    "textColor": "#4A1525",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_1e9eda5252785626",
    "group": "Meme & Xà lơ",
    "emoji": "😑",
    "text": "Thân chưa mà dỡn",
    "colors": [
      "#90A4AE",
      "#90A4AE"
    ],
    "backgroundStart": "#90A4AE",
    "backgroundEnd": "#90A4AE",
    "textColor": "#102027",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_ca9e7a51b2f0f647",
    "group": "Meme & Xà lơ",
    "emoji": "😒",
    "text": "ủa rồi ai mượn?",
    "colors": [
      "#FFB74D",
      "#FFB74D"
    ],
    "backgroundStart": "#FFB74D",
    "backgroundEnd": "#FFB74D",
    "textColor": "#3E2723",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_6c94e866f5da4185",
    "group": "Meme & Xà lơ",
    "emoji": "😭",
    "text": "có ra dại không",
    "colors": [
      "#F48FB1",
      "#F48FB1"
    ],
    "backgroundStart": "#F48FB1",
    "backgroundEnd": "#F48FB1",
    "textColor": "#4A1525",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_be26bc5decfc2e77",
    "group": "Meme & Xà lơ",
    "emoji": "🤢",
    "text": "bạn mình nhưng hệ điều hành lỗi",
    "colors": [
      "#4DB6AC",
      "#4DB6AC"
    ],
    "backgroundStart": "#4DB6AC",
    "backgroundEnd": "#4DB6AC",
    "textColor": "#004D40",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_11f7cf1265a5bcb8",
    "group": "Meme & Xà lơ",
    "emoji": "🤡",
    "text": "ai rồi cũng khác, riêng bạn thì cấn",
    "colors": [
      "#7986CB",
      "#7986CB"
    ],
    "backgroundStart": "#7986CB",
    "backgroundEnd": "#7986CB",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_d11e8b5a0c84490c",
    "group": "Meme & Xà lơ",
    "emoji": "🤡",
    "text": "tưởng gì, hóa ra tưởng tượng",
    "colors": [
      "#64B5F6",
      "#64B5F6"
    ],
    "backgroundStart": "#64B5F6",
    "backgroundEnd": "#64B5F6",
    "textColor": "#0D47A1",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_da4ab6974c8c4131",
    "group": "Meme & Xà lơ",
    "emoji": "😜",
    "text": "bé hông có sai, tại đời sai",
    "colors": [
      "#F48FB1",
      "#F48FB1"
    ],
    "backgroundStart": "#F48FB1",
    "backgroundEnd": "#F48FB1",
    "textColor": "#4A1525",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_2c8f1dfbafc73402",
    "group": "Meme & Xà lơ",
    "emoji": "😑",
    "text": "sống sao cho vừa lòng thiên hạ",
    "colors": [
      "#FFD54F",
      "#FFD54F"
    ],
    "backgroundStart": "#FFD54F",
    "backgroundEnd": "#FFD54F",
    "textColor": "#3E2723",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_442a7d1800d4679b",
    "group": "Meme & Xà lơ",
    "emoji": "🎁",
    "text": "Bóc trúng sít rịt",
    "colors": [
      "#9C27B0",
      "#9C27B0"
    ],
    "backgroundStart": "#9C27B0",
    "backgroundEnd": "#9C27B0",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_41c299905bbd825c",
    "group": "Meme & Xà lơ",
    "emoji": "😇",
    "text": "Hên lắm mới xui được vậy á",
    "colors": [
      "#FFCC80",
      "#FFCC80"
    ],
    "backgroundStart": "#FFCC80",
    "backgroundEnd": "#FFCC80",
    "textColor": "#4E342E",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_dd1e0cb99e8fd1da",
    "group": "Meme & Xà lơ",
    "emoji": "🎮",
    "text": "Giảm sức mạnh con tướng",
    "colors": [
      "#2E7D32",
      "#2E7D32"
    ],
    "backgroundStart": "#2E7D32",
    "backgroundEnd": "#2E7D32",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_3a27d76cfb41d242",
    "group": "Meme & Xà lơ",
    "emoji": "🔞",
    "text": "Phụ huynh đừng xem",
    "colors": [
      "#C62828",
      "#C62828"
    ],
    "backgroundStart": "#C62828",
    "backgroundEnd": "#C62828",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_4788590310c46db6",
    "group": "Meme & Xà lơ",
    "emoji": "👌",
    "text": "Không vấn đề gì luôn",
    "colors": [
      "#2E7D32",
      "#2E7D32"
    ],
    "backgroundStart": "#2E7D32",
    "backgroundEnd": "#2E7D32",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_c288798fcc67ca38",
    "group": "Meme & Xà lơ",
    "emoji": "⚰️",
    "text": "Xin vĩnh biệt cụ",
    "colors": [
      "#424242",
      "#424242"
    ],
    "backgroundStart": "#424242",
    "backgroundEnd": "#424242",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_5d08e4fcc69a6ba6",
    "group": "Meme & Xà lơ",
    "emoji": "🆘",
    "text": "ét ô ét",
    "colors": [
      "#FFCDD2",
      "#FFCDD2"
    ],
    "backgroundStart": "#FFCDD2",
    "backgroundEnd": "#FFCDD2",
    "textColor": "#B71C1C",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_e91b70b2708e0c19",
    "group": "Meme & Xà lơ",
    "emoji": "🖐️",
    "text": "nào không trêu bạn",
    "colors": [
      "#B0BEC5",
      "#B0BEC5"
    ],
    "backgroundStart": "#B0BEC5",
    "backgroundEnd": "#B0BEC5",
    "textColor": "#263238",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_3a8696027ca7053a",
    "group": "Meme & Xà lơ",
    "emoji": "🖐️",
    "text": "thân chưa mà giỡn 😉",
    "colors": [
      "#D7CCC8",
      "#D7CCC8"
    ],
    "backgroundStart": "#D7CCC8",
    "backgroundEnd": "#D7CCC8",
    "textColor": "#3E2723",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_0f110b85ae73c7e3",
    "group": "Meme & Xà lơ",
    "emoji": "🤡",
    "text": "ăn nói xà lơ 🤡",
    "colors": [
      "#FFCDD2",
      "#FFCDD2"
    ],
    "backgroundStart": "#FFCDD2",
    "backgroundEnd": "#FFCDD2",
    "textColor": "#B71C1C",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_2a895c1db105da96",
    "group": "Meme & Xà lơ",
    "emoji": "💅",
    "text": "tôi tưởng ai cũng có chứ taa",
    "colors": [
      "#FFE082",
      "#FFE082"
    ],
    "backgroundStart": "#FFE082",
    "backgroundEnd": "#FFE082",
    "textColor": "#4E342E",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_57c54416b7b5e1a6",
    "group": "Meme & Xà lơ",
    "emoji": "😲",
    "text": "về kể kh ai tin :))",
    "colors": [
      "#E1BEE7",
      "#E1BEE7"
    ],
    "backgroundStart": "#E1BEE7",
    "backgroundEnd": "#E1BEE7",
    "textColor": "#4A148C",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_701a93566a220d28",
    "group": "Meme & Xà lơ",
    "emoji": "🥺",
    "text": "mắc cỡ quá m ơi :))",
    "colors": [
      "#F8BBD0",
      "#F8BBD0"
    ],
    "backgroundStart": "#F8BBD0",
    "backgroundEnd": "#F8BBD0",
    "textColor": "#880E4F",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_1a0ae4eff29d9dc8",
    "group": "Meme & Xà lơ",
    "emoji": "❤️",
    "text": "i love lạp xưởng ❤️❤️❤️",
    "colors": [
      "#EF9A9A",
      "#EF9A9A"
    ],
    "backgroundStart": "#EF9A9A",
    "backgroundEnd": "#EF9A9A",
    "textColor": "#B71C1C",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_14e44023722d5bc0",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🫠",
    "text": "Bất ổn thật sự",
    "colors": [
      "#37474F",
      "#37474F"
    ],
    "backgroundStart": "#37474F",
    "backgroundEnd": "#37474F",
    "textColor": "#ECEFF1",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_db14593ccf6e1919",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "⚡",
    "text": "Này là hết cứu",
    "colors": [
      "#263238",
      "#263238"
    ],
    "backgroundStart": "#263238",
    "backgroundEnd": "#263238",
    "textColor": "#CFD8DC",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_345623ad8396623a",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🥴",
    "text": "hết cứu thiệt chứ",
    "colors": [
      "#455A64",
      "#455A64"
    ],
    "backgroundStart": "#455A64",
    "backgroundEnd": "#455A64",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_be0b07fae6d15c98",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "💀",
    "text": "tới công chuyện nữa rồi",
    "colors": [
      "#37474F",
      "#37474F"
    ],
    "backgroundStart": "#37474F",
    "backgroundEnd": "#37474F",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_b34edd30df0f8350",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🐉",
    "text": "Toang thật rồi",
    "colors": [
      "#B71C1C",
      "#B71C1C"
    ],
    "backgroundStart": "#B71C1C",
    "backgroundEnd": "#B71C1C",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_8d537a53c6d43e7b",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "❗",
    "text": "Tới rồi tới rồi",
    "colors": [
      "#C62828",
      "#C62828"
    ],
    "backgroundStart": "#C62828",
    "backgroundEnd": "#C62828",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_92bc66e2086214f1",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "😭",
    "text": "gòi xong lun á",
    "colors": [
      "#7986CB",
      "#7986CB"
    ],
    "backgroundStart": "#7986CB",
    "backgroundEnd": "#7986CB",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_efa9a05e88d8f625",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "💀",
    "text": "xỉu ngang xỉu dọc",
    "colors": [
      "#D1C4E9",
      "#D1C4E9"
    ],
    "backgroundStart": "#D1C4E9",
    "backgroundEnd": "#D1C4E9",
    "textColor": "#311B92",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_f9daa1288d343795",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "📉",
    "text": "Gục ngã",
    "colors": [
      "#3949AB",
      "#3949AB"
    ],
    "backgroundStart": "#3949AB",
    "backgroundEnd": "#3949AB",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_0aa4e95540f767d4",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🏳️",
    "text": "Bất lực",
    "colors": [
      "#546E7A",
      "#546E7A"
    ],
    "backgroundStart": "#546E7A",
    "backgroundEnd": "#546E7A",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_d41d7c555a204142",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "😢",
    "text": "Rớt nước mắt",
    "colors": [
      "#1E88E5",
      "#1E88E5"
    ],
    "backgroundStart": "#1E88E5",
    "backgroundEnd": "#1E88E5",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_965192c9437cbacc",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🌪️",
    "text": "Tiền đình",
    "colors": [
      "#8E24AA",
      "#8E24AA"
    ],
    "backgroundStart": "#8E24AA",
    "backgroundEnd": "#8E24AA",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_95ad3c21f50a48a1",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🧠",
    "text": "não đang bảo trì",
    "colors": [
      "#26A69A",
      "#26A69A"
    ],
    "backgroundStart": "#26A69A",
    "backgroundEnd": "#26A69A",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_bbec79c6a241749c",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🤯",
    "text": "Overthinking vai chưởng",
    "colors": [
      "#455A64",
      "#455A64"
    ],
    "backgroundStart": "#455A64",
    "backgroundEnd": "#455A64",
    "textColor": "#ECEFF1",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_748c5c7c8ce3de89",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "😶",
    "text": "Trầm cảm nhẹ",
    "colors": [
      "#37474F",
      "#37474F"
    ],
    "backgroundStart": "#37474F",
    "backgroundEnd": "#37474F",
    "textColor": "#CFD8DC",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_ce0838cc7207358f",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🗿",
    "text": "Không cảm xúc",
    "colors": [
      "#212121",
      "#212121"
    ],
    "backgroundStart": "#212121",
    "backgroundEnd": "#212121",
    "textColor": "#BDBDBD",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_1ab9364e48fc0b7d",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🙂",
    "text": "miệng cười nhưng lòng thì kh",
    "colors": [
      "#546E7A",
      "#546E7A"
    ],
    "backgroundStart": "#546E7A",
    "backgroundEnd": "#546E7A",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_113063f5a449d1f2",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🥀",
    "text": "hôm nay tôi buồn",
    "colors": [
      "#263238",
      "#263238"
    ],
    "backgroundStart": "#263238",
    "backgroundEnd": "#263238",
    "textColor": "#CFD8DC",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_90571a07572cd989",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🌙",
    "text": "đêm nay ai ôm nỗi buồn",
    "colors": [
      "#283593",
      "#283593"
    ],
    "backgroundStart": "#283593",
    "backgroundEnd": "#283593",
    "textColor": "#E8EAF6",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_4c98286e6cc31186",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "😢",
    "text": "em ổn, ổn áp lực",
    "colors": [
      "#FFB74D",
      "#FFB74D"
    ],
    "backgroundStart": "#FFB74D",
    "backgroundEnd": "#FFB74D",
    "textColor": "#3E2723",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_68fe65f937b4a4a8",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🫂",
    "text": "thôi thì mình lại một mình",
    "colors": [
      "#78909C",
      "#78909C"
    ],
    "backgroundStart": "#78909C",
    "backgroundEnd": "#78909C",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_47955fa946c2a5b4",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🥺",
    "text": "tui là nạn nhân",
    "colors": [
      "#FFAB91",
      "#FFAB91"
    ],
    "backgroundStart": "#FFAB91",
    "backgroundEnd": "#FFAB91",
    "textColor": "#3E2723",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_2768d0fe692ec64f",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🆘",
    "text": "òi ai cứu tui",
    "colors": [
      "#FFCDD2",
      "#FFCDD2"
    ],
    "backgroundStart": "#FFCDD2",
    "backgroundEnd": "#FFCDD2",
    "textColor": "#B71C1C",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_84bdf3bfadf011a5",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🌪️",
    "text": "Sóng gió phủ đời trai",
    "colors": [
      "#455A64",
      "#455A64"
    ],
    "backgroundStart": "#455A64",
    "backgroundEnd": "#455A64",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_c1e234e97930f99c",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "💔",
    "text": "thương người không thương",
    "colors": [
      "#CE93D8",
      "#CE93D8"
    ],
    "backgroundStart": "#CE93D8",
    "backgroundEnd": "#CE93D8",
    "textColor": "#4A148C",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_07cd2734e5cc8fe2",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "😉",
    "text": "lại tự mình đa tình",
    "colors": [
      "#F48FB1",
      "#F48FB1"
    ],
    "backgroundStart": "#F48FB1",
    "backgroundEnd": "#F48FB1",
    "textColor": "#4A1525",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_e07750ca5b6835cf",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🌧️",
    "text": "chắc tại mình không đủ tốt",
    "colors": [
      "#455A64",
      "#455A64"
    ],
    "backgroundStart": "#455A64",
    "backgroundEnd": "#455A64",
    "textColor": "#ECEFF1",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_9bf4b4b0ea5ea1d2",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🥀",
    "text": "một chút hy vọng, một đống thất vọng",
    "colors": [
      "#AD1457",
      "#AD1457"
    ],
    "backgroundStart": "#AD1457",
    "backgroundEnd": "#AD1457",
    "textColor": "#FCE4EC",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_8a2d3ae35f98e478",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "💭",
    "text": "hết duyên hay hết thương?",
    "colors": [
      "#546E7A",
      "#546E7A"
    ],
    "backgroundStart": "#546E7A",
    "backgroundEnd": "#546E7A",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_ef5622d656bb58ac",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🩶",
    "text": "người vui có nhớ người buồn",
    "colors": [
      "#78909C",
      "#78909C"
    ],
    "backgroundStart": "#78909C",
    "backgroundEnd": "#78909C",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_9bb97e15184568a2",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🩻",
    "text": "đã xem, chưa rep, đã đau",
    "colors": [
      "#37474F",
      "#37474F"
    ],
    "backgroundStart": "#37474F",
    "backgroundEnd": "#37474F",
    "textColor": "#CFD8DC",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_7c46b88885bc19a8",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🛑",
    "text": "đừng im lặng với em mà",
    "colors": [
      "#F48FB1",
      "#F48FB1"
    ],
    "backgroundStart": "#F48FB1",
    "backgroundEnd": "#F48FB1",
    "textColor": "#4A1525",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_f1981627603748da",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🙄",
    "text": "nhớ thì nhớ, quay lại thì thôi",
    "colors": [
      "#FFE082",
      "#FFE082"
    ],
    "backgroundStart": "#FFE082",
    "backgroundEnd": "#FFE082",
    "textColor": "#4E342E",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_19a393637457f3e4",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🥲",
    "text": "em hong có dỗi, em chỉ buồn",
    "colors": [
      "#AED581",
      "#AED581"
    ],
    "backgroundStart": "#AED581",
    "backgroundEnd": "#AED581",
    "textColor": "#1B5E20",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "custom_4281443912454362723",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "😤",
    "text": "Dỗi rồi",
    "colors": [
      "#FF8A65",
      "#FF8A65"
    ],
    "backgroundStart": "#FF8A65",
    "backgroundEnd": "#FF8A65",
    "textColor": "#3E2723",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_dcd5d1a133dc7625",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🥺",
    "text": "thui mừ đừng có chọc bé",
    "colors": [
      "#FFB74D",
      "#FFB74D"
    ],
    "backgroundStart": "#FFB74D",
    "backgroundEnd": "#FFB74D",
    "textColor": "#3E2723",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_caf970c9c9300bf1",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "😾",
    "text": "đừng có làm bé quạo",
    "colors": [
      "#FFE082",
      "#FFE082"
    ],
    "backgroundStart": "#FFE082",
    "backgroundEnd": "#FFE082",
    "textColor": "#4E342E",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_5c80abac6759a581",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🥺",
    "text": "Xin lũi được chưa",
    "colors": [
      "#F8BBD0",
      "#F8BBD0"
    ],
    "backgroundStart": "#F8BBD0",
    "backgroundEnd": "#F8BBD0",
    "textColor": "#880E4F",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_300085e532a3c5a4",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "😭",
    "text": "bíc gòi khổ lém",
    "colors": [
      "#FFAB91",
      "#FFAB91"
    ],
    "backgroundStart": "#FFAB91",
    "backgroundEnd": "#FFAB91",
    "textColor": "#3E2723",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_d16d45482443a28f",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🥹",
    "text": "hong bé ơi",
    "colors": [
      "#F48FB1",
      "#F48FB1"
    ],
    "backgroundStart": "#F48FB1",
    "backgroundEnd": "#F48FB1",
    "textColor": "#4A1525",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_bc2212c400bb5d77",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🤗",
    "text": "khum có bíc nữa",
    "colors": [
      "#FFE082",
      "#FFE082"
    ],
    "backgroundStart": "#FFE082",
    "backgroundEnd": "#FFE082",
    "textColor": "#4E342E",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_67a284593a3b8cba",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🤬",
    "text": "cái đéo má ??",
    "colors": [
      "#D84315",
      "#D84315"
    ],
    "backgroundStart": "#D84315",
    "backgroundEnd": "#D84315",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_491ccd7fd8c6ccf4",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "❗",
    "text": "Cái gì vậy trời",
    "colors": [
      "#E53935",
      "#E53935"
    ],
    "backgroundStart": "#E53935",
    "backgroundEnd": "#E53935",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_92695d24e629685f",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "❓",
    "text": "Không thể tin nổi",
    "colors": [
      "#5E35B1",
      "#5E35B1"
    ],
    "backgroundStart": "#5E35B1",
    "backgroundEnd": "#5E35B1",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_1f0a86db4d337c89",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🤯",
    "text": "vì m ơi?",
    "colors": [
      "#7986CB",
      "#7986CB"
    ],
    "backgroundStart": "#7986CB",
    "backgroundEnd": "#7986CB",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_f6ee12aff138bfed",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "❓",
    "text": "Ủa alo",
    "colors": [
      "#FFB300",
      "#FFB300"
    ],
    "backgroundStart": "#FFB300",
    "backgroundEnd": "#FFB300",
    "textColor": "#212121",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_eac244abb4b2fc21",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "😭",
    "text": "Ủa alo, gì dạ?",
    "colors": [
      "#80CBC4",
      "#80CBC4"
    ],
    "backgroundStart": "#80CBC4",
    "backgroundEnd": "#80CBC4",
    "textColor": "#004D40",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_5655eed33728772f",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🤨",
    "text": "hỏ?",
    "colors": [
      "#EF9A9A",
      "#EF9A9A"
    ],
    "backgroundStart": "#EF9A9A",
    "backgroundEnd": "#EF9A9A",
    "textColor": "#4A1525",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_2fb189223c00b6f0",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🥲",
    "text": "lại phải lọ",
    "colors": [
      "#A5D6A7",
      "#A5D6A7"
    ],
    "backgroundStart": "#A5D6A7",
    "backgroundEnd": "#A5D6A7",
    "textColor": "#1B5E20",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_857bc5512d53d13d",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "😒",
    "text": "nói chuyện nghe mắc mệt",
    "colors": [
      "#FF8A65",
      "#FF8A65"
    ],
    "backgroundStart": "#FF8A65",
    "backgroundEnd": "#FF8A65",
    "textColor": "#3E2723",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_241c3fd39b29668c",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🙄",
    "text": "đúng là hết nói nổi",
    "colors": [
      "#90A4AE",
      "#90A4AE"
    ],
    "backgroundStart": "#90A4AE",
    "backgroundEnd": "#90A4AE",
    "textColor": "#102027",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_85cdfa9a978d4425",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "😒",
    "text": "Chán bố mày đi",
    "colors": [
      "#C62828",
      "#C62828"
    ],
    "backgroundStart": "#C62828",
    "backgroundEnd": "#C62828",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_db0fddbea53a2423",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🙉",
    "text": "Tuyệt đối không nghe",
    "colors": [
      "#D32F2F",
      "#D32F2F"
    ],
    "backgroundStart": "#D32F2F",
    "backgroundEnd": "#D32F2F",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_a2df084b681369f1",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🙈",
    "text": "không biết, không thấy, không nghe",
    "colors": [
      "#D7CCC8",
      "#D7CCC8"
    ],
    "backgroundStart": "#D7CCC8",
    "backgroundEnd": "#D7CCC8",
    "textColor": "#3E2723",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_d529ece60eb2407f",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🤫",
    "text": "nói ít thôi, lộ hết bây giờ",
    "colors": [
      "#4DB6AC",
      "#4DB6AC"
    ],
    "backgroundStart": "#4DB6AC",
    "backgroundEnd": "#4DB6AC",
    "textColor": "#004D40",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_fa6ba64a6c0fb047",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "😶",
    "text": "Người im lặng gặp người hay quên",
    "colors": [
      "#78909C",
      "#78909C"
    ],
    "backgroundStart": "#78909C",
    "backgroundEnd": "#78909C",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_41b50e06e5995dd3",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🤫",
    "text": "Nói hết bí mật thì có yêu hong",
    "colors": [
      "#CE93D8",
      "#CE93D8"
    ],
    "backgroundStart": "#CE93D8",
    "backgroundEnd": "#CE93D8",
    "textColor": "#4A148C",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_83c62d00f82161d1",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "❗",
    "text": "ê nha má",
    "colors": [
      "#EF9A9A",
      "#EF9A9A"
    ],
    "backgroundStart": "#EF9A9A",
    "backgroundEnd": "#EF9A9A",
    "textColor": "#4A1525",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_e072222eb20d1dbe",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "❓",
    "text": "ê ????",
    "colors": [
      "#B0BEC5",
      "#B0BEC5"
    ],
    "backgroundStart": "#B0BEC5",
    "backgroundEnd": "#B0BEC5",
    "textColor": "#263238",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_dae5b26a7108d3bc",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🤷",
    "text": "chịu luôn á",
    "colors": [
      "#BCAAA4",
      "#BCAAA4"
    ],
    "backgroundStart": "#BCAAA4",
    "backgroundEnd": "#BCAAA4",
    "textColor": "#3E2723",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_b6a57441622f896b",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🤦",
    "text": "điên đầu quá đi mất",
    "colors": [
      "#B39DDB",
      "#B39DDB"
    ],
    "backgroundStart": "#B39DDB",
    "backgroundEnd": "#B39DDB",
    "textColor": "#311B92",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_d731f21794fe5a5f",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🪫",
    "text": "mắc mệt quá m ơi",
    "colors": [
      "#FFCCBC",
      "#FFCCBC"
    ],
    "backgroundStart": "#FFCCBC",
    "backgroundEnd": "#FFCCBC",
    "textColor": "#3E2723",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_e34675ec08a6d14d",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "☁️",
    "text": "ý là mệt á 😶",
    "colors": [
      "#607D8B",
      "#607D8B"
    ],
    "backgroundStart": "#607D8B",
    "backgroundEnd": "#607D8B",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_735abc5a6e4495ae",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🥲",
    "text": "lại một mình nấy",
    "colors": [
      "#90A4AE",
      "#90A4AE"
    ],
    "backgroundStart": "#90A4AE",
    "backgroundEnd": "#90A4AE",
    "textColor": "#102027",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_6e7d49bf32f0e687",
    "group": "Tâm trạng & Bất ổn",
    "emoji": "🌙",
    "text": "alone 😭",
    "colors": [
      "#FFE082",
      "#FFE082"
    ],
    "backgroundStart": "#FFE082",
    "backgroundEnd": "#FFE082",
    "textColor": "#4E342E",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_a15149b49d28ee0a",
    "group": "Deadline, Học hành & Tiền",
    "emoji": "🔥",
    "text": "Deadline dí tụt quần",
    "colors": [
      "#D32F2F",
      "#D32F2F"
    ],
    "backgroundStart": "#D32F2F",
    "backgroundEnd": "#D32F2F",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_e25b268ae133c884",
    "group": "Deadline, Học hành & Tiền",
    "emoji": "📚",
    "text": "đời cho gì nhận nấy, trừ dead!",
    "colors": [
      "#FFE082",
      "#FFE082"
    ],
    "backgroundStart": "#FFE082",
    "backgroundEnd": "#FFE082",
    "textColor": "#4E342E",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_dc761554d85660f8",
    "group": "Deadline, Học hành & Tiền",
    "emoji": "🤡",
    "text": "Đi làm vì đam mê",
    "colors": [
      "#FF7043",
      "#FF7043"
    ],
    "backgroundStart": "#FF7043",
    "backgroundEnd": "#FF7043",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_ed75090a7407e81c",
    "group": "Deadline, Học hành & Tiền",
    "emoji": "🐍",
    "text": "Cả ổ rắn độc",
    "colors": [
      "#2E7D32",
      "#2E7D32"
    ],
    "backgroundStart": "#2E7D32",
    "backgroundEnd": "#2E7D32",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_b36c5d3ebf71ea1d",
    "group": "Deadline, Học hành & Tiền",
    "emoji": "☕",
    "text": "Cần nạp cafein gấp",
    "colors": [
      "#5D4037",
      "#5D4037"
    ],
    "backgroundStart": "#5D4037",
    "backgroundEnd": "#5D4037",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_5d1b474bf5f37709",
    "group": "Deadline, Học hành & Tiền",
    "emoji": "💸",
    "text": "Tiền đâu mà tiêu",
    "colors": [
      "#00897B",
      "#00897B"
    ],
    "backgroundStart": "#00897B",
    "backgroundEnd": "#00897B",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_9d999ada8ff0f5bc",
    "group": "Deadline, Học hành & Tiền",
    "emoji": "💸",
    "text": "Lúc nào có tiền thì mới đi á",
    "colors": [
      "#455A64",
      "#455A64"
    ],
    "backgroundStart": "#455A64",
    "backgroundEnd": "#455A64",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_9560c6d7edd732eb",
    "group": "Deadline, Học hành & Tiền",
    "emoji": "💳",
    "text": "đọc số tài khoản",
    "colors": [
      "#1E88E5",
      "#1E88E5"
    ],
    "backgroundStart": "#1E88E5",
    "backgroundEnd": "#1E88E5",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_2910a94f31e8532c",
    "group": "Deadline, Học hành & Tiền",
    "emoji": "💰",
    "text": "Có tiền làm phiền thiên hạ",
    "colors": [
      "#FDD835",
      "#FDD835"
    ],
    "backgroundStart": "#FDD835",
    "backgroundEnd": "#FDD835",
    "textColor": "#212121",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_36c85452a4866316",
    "group": "Deadline, Học hành & Tiền",
    "emoji": "💰",
    "text": "có tiền thì nói chuyện tiếp",
    "colors": [
      "#FBC02D",
      "#FBC02D"
    ],
    "backgroundStart": "#FBC02D",
    "backgroundEnd": "#FBC02D",
    "textColor": "#212121",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_01a6a7cc00f7af0b",
    "group": "Deadline, Học hành & Tiền",
    "emoji": "💰",
    "text": "độc lập tài chính, độc thân tín dụng",
    "colors": [
      "#66BB6A",
      "#66BB6A"
    ],
    "backgroundStart": "#66BB6A",
    "backgroundEnd": "#66BB6A",
    "textColor": "#1B5E20",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_fff81118c94c316f",
    "group": "Deadline, Học hành & Tiền",
    "emoji": "🥔",
    "text": "Cứ từ từ khoai sẽ nhừ",
    "colors": [
      "#9CCC65",
      "#9CCC65"
    ],
    "backgroundStart": "#9CCC65",
    "backgroundEnd": "#9CCC65",
    "textColor": "#1B5E20",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_6c6b5b7aead01fdf",
    "group": "Deadline, Học hành & Tiền",
    "emoji": "🎲",
    "text": "Kiểm tra nhân phẩm",
    "colors": [
      "#BA68C8",
      "#BA68C8"
    ],
    "backgroundStart": "#BA68C8",
    "backgroundEnd": "#BA68C8",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_1e1ca41d4e5cb83e",
    "group": "Deadline, Học hành & Tiền",
    "emoji": "💤",
    "text": "giấc buồn ngủ",
    "colors": [
      "#9FA8DA",
      "#9FA8DA"
    ],
    "backgroundStart": "#9FA8DA",
    "backgroundEnd": "#9FA8DA",
    "textColor": "#1A237E",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_16875397a6863418",
    "group": "Deadline, Học hành & Tiền",
    "emoji": "📚",
    "text": "lười học quáa",
    "colors": [
      "#E1BEE7",
      "#E1BEE7"
    ],
    "backgroundStart": "#E1BEE7",
    "backgroundEnd": "#E1BEE7",
    "textColor": "#4A148C",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_a4d579ee44c5726d",
    "group": "Deadline, Học hành & Tiền",
    "emoji": "🏃",
    "text": "+1 máy bị deadline dí 🏃",
    "colors": [
      "#FFCCBC",
      "#FFCCBC"
    ],
    "backgroundStart": "#FFCCBC",
    "backgroundEnd": "#FFCCBC",
    "textColor": "#3E2723",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_5a63a486907c4854",
    "group": "Deadline, Học hành & Tiền",
    "emoji": "🔥",
    "text": "cháy ví",
    "colors": [
      "#FFAB91",
      "#FFAB91"
    ],
    "backgroundStart": "#FFAB91",
    "backgroundEnd": "#FFAB91",
    "textColor": "#3E2723",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_ff77347b73fa007f",
    "group": "Deadline, Học hành & Tiền",
    "emoji": "💸",
    "text": "hết tiền vì cái này =))",
    "colors": [
      "#D7CCC8",
      "#D7CCC8"
    ],
    "backgroundStart": "#D7CCC8",
    "backgroundEnd": "#D7CCC8",
    "textColor": "#3E2723",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_68ae53f4735acfe8",
    "group": "Daily & Đời thường",
    "emoji": "☀️",
    "text": "Ngày mới vui vẻ",
    "colors": [
      "#FDD835",
      "#FDD835"
    ],
    "backgroundStart": "#FDD835",
    "backgroundEnd": "#FDD835",
    "textColor": "#212121",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_8b6f0e01b1fa26df",
    "group": "Daily & Đời thường",
    "emoji": "☕",
    "text": "Coffee Time!",
    "colors": [
      "#6D4C41",
      "#6D4C41"
    ],
    "backgroundStart": "#6D4C41",
    "backgroundEnd": "#6D4C41",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_1a25c6ecbc02230e",
    "group": "Daily & Đời thường",
    "emoji": "🍃",
    "text": "Matcha Latte 🍵",
    "colors": [
      "#81C784",
      "#81C784"
    ],
    "backgroundStart": "#81C784",
    "backgroundEnd": "#81C784",
    "textColor": "#1B5E20",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_56090b5ddf1ee88f",
    "group": "Daily & Đời thường",
    "emoji": "🍦",
    "text": "Mixue Time!",
    "colors": [
      "#FFCDD2",
      "#FFCDD2"
    ],
    "backgroundStart": "#FFCDD2",
    "backgroundEnd": "#FFCDD2",
    "textColor": "#B71C1C",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_ec153e49a63049be",
    "group": "Daily & Đời thường",
    "emoji": "🧋",
    "text": "tiền không mua được tất cả, nhưng mua đc trà sữa",
    "colors": [
      "#D7CCC8",
      "#D7CCC8"
    ],
    "backgroundStart": "#D7CCC8",
    "backgroundEnd": "#D7CCC8",
    "textColor": "#3E2723",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_a836eb7314752850",
    "group": "Daily & Đời thường",
    "emoji": "🍽️",
    "text": "Ăn cơm chưa?",
    "colors": [
      "#FB8C00",
      "#FB8C00"
    ],
    "backgroundStart": "#FB8C00",
    "backgroundEnd": "#FB8C00",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_1344fa944f279271",
    "group": "Daily & Đời thường",
    "emoji": "🍽️",
    "text": "Dinner Time!",
    "colors": [
      "#EF9A9A",
      "#EF9A9A"
    ],
    "backgroundStart": "#EF9A9A",
    "backgroundEnd": "#EF9A9A",
    "textColor": "#4A1525",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_e423b771a7f02382",
    "group": "Daily & Đời thường",
    "emoji": "✈️",
    "text": "Đi chơi không?",
    "colors": [
      "#5C6BC0",
      "#5C6BC0"
    ],
    "backgroundStart": "#5C6BC0",
    "backgroundEnd": "#5C6BC0",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_6da39b51b401fa18",
    "group": "Daily & Đời thường",
    "emoji": "🍻",
    "text": "tuyệt vời, uống nào!",
    "colors": [
      "#FFE082",
      "#FFE082"
    ],
    "backgroundStart": "#FFE082",
    "backgroundEnd": "#FFE082",
    "textColor": "#4E342E",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_3d5b41489c67d665",
    "group": "Daily & Đời thường",
    "emoji": "🛍️",
    "text": "Shopping Time!",
    "colors": [
      "#5C6BC0",
      "#5C6BC0"
    ],
    "backgroundStart": "#5C6BC0",
    "backgroundEnd": "#5C6BC0",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_2366e25b95832ed2",
    "group": "Daily & Đời thường",
    "emoji": "🎬",
    "text": "Cinema Time!",
    "colors": [
      "#212121",
      "#212121"
    ],
    "backgroundStart": "#212121",
    "backgroundEnd": "#212121",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_ca460b374fa5c43c",
    "group": "Daily & Đời thường",
    "emoji": "📷",
    "text": "Tuyệt đối điện ảnh",
    "colors": [
      "#37474F",
      "#37474F"
    ],
    "backgroundStart": "#37474F",
    "backgroundEnd": "#37474F",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_6002067c6d0490dc",
    "group": "Daily & Đời thường",
    "emoji": "📷",
    "text": "Quá là điện ảnh",
    "colors": [
      "#4DB6AC",
      "#4DB6AC"
    ],
    "backgroundStart": "#4DB6AC",
    "backgroundEnd": "#4DB6AC",
    "textColor": "#004D40",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_a59df8694ae2e3a9",
    "group": "Daily & Đời thường",
    "emoji": "📸",
    "text": "Locket Time!",
    "colors": [
      "#FFB300",
      "#FFB300"
    ],
    "backgroundStart": "#FFB300",
    "backgroundEnd": "#FFB300",
    "textColor": "#212121",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_0ce7faa126e8e5a0",
    "group": "Daily & Đời thường",
    "emoji": "🌴",
    "text": "Chilling Time!",
    "colors": [
      "#F8BBD0",
      "#F8BBD0"
    ],
    "backgroundStart": "#F8BBD0",
    "backgroundEnd": "#F8BBD0",
    "textColor": "#880E4F",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_c6fdfdf78e1a97c1",
    "group": "Daily & Đời thường",
    "emoji": "🎓",
    "text": "Happy Graduation Day!",
    "colors": [
      "#3949AB",
      "#3949AB"
    ],
    "backgroundStart": "#3949AB",
    "backgroundEnd": "#3949AB",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_e4c93ee26572f587",
    "group": "Daily & Đời thường",
    "emoji": "🌊",
    "text": "Biển ơiiii",
    "colors": [
      "#4FC3F7",
      "#4FC3F7"
    ],
    "backgroundStart": "#4FC3F7",
    "backgroundEnd": "#4FC3F7",
    "textColor": "#01579B",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_4415e90499e0a9f8",
    "group": "Daily & Đời thường",
    "emoji": "🌧️",
    "text": "Hồi chiều trời mưa...",
    "colors": [
      "#455A64",
      "#455A64"
    ],
    "backgroundStart": "#455A64",
    "backgroundEnd": "#455A64",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_950b39a8afdf5fff",
    "group": "Daily & Đời thường",
    "emoji": "🤧",
    "text": "Cảm lạnh",
    "colors": [
      "#4DD0E1",
      "#4DD0E1"
    ],
    "backgroundStart": "#4DD0E1",
    "backgroundEnd": "#4DD0E1",
    "textColor": "#004D40",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_37f9a0d7061c2c41",
    "group": "Daily & Đời thường",
    "emoji": "🌌",
    "text": "nhìn bầu trời màu dạ lý hương",
    "colors": [
      "#3949AB",
      "#3949AB"
    ],
    "backgroundStart": "#3949AB",
    "backgroundEnd": "#3949AB",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_09d0ed214f2e8c15",
    "group": "Daily & Đời thường",
    "emoji": "🪐",
    "text": "Night Vibes 🌌",
    "colors": [
      "#311B92",
      "#311B92"
    ],
    "backgroundStart": "#311B92",
    "backgroundEnd": "#311B92",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_ba2d69bcaa173b70",
    "group": "Daily & Đời thường",
    "emoji": "😴",
    "text": "Ngủ ngon",
    "colors": [
      "#283593",
      "#283593"
    ],
    "backgroundStart": "#283593",
    "backgroundEnd": "#283593",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_23f13a168080ef61",
    "group": "Daily & Đời thường",
    "emoji": "🌙",
    "text": "Sweet Dream 🌌",
    "colors": [
      "#3949AB",
      "#3949AB"
    ],
    "backgroundStart": "#3949AB",
    "backgroundEnd": "#3949AB",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_9eeaeebd2e513c45",
    "group": "Daily & Đời thường",
    "emoji": "📣",
    "text": "nhiệm vụ hệ thống: đi ngủ",
    "colors": [
      "#5C6BC0",
      "#5C6BC0"
    ],
    "backgroundStart": "#5C6BC0",
    "backgroundEnd": "#5C6BC0",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_69ef57af4a5918b2",
    "group": "Daily & Đời thường",
    "emoji": "😴",
    "text": "đã đến lúc tắt nguồn",
    "colors": [
      "#37474F",
      "#37474F"
    ],
    "backgroundStart": "#37474F",
    "backgroundEnd": "#37474F",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_ab6559bcf905311f",
    "group": "Daily & Đời thường",
    "emoji": "🤯",
    "text": "não nghỉ làm, tay vẫn online",
    "colors": [
      "#FF7043",
      "#FF7043"
    ],
    "backgroundStart": "#FF7043",
    "backgroundEnd": "#FF7043",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_a5dc87af207bca38",
    "group": "Daily & Đời thường",
    "emoji": "🥴",
    "text": "buồn ngủ nhưng chưa chịu ngủ",
    "colors": [
      "#7E57C2",
      "#7E57C2"
    ],
    "backgroundStart": "#7E57C2",
    "backgroundEnd": "#7E57C2",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_2a0641b1669dd4a2",
    "group": "Daily & Đời thường",
    "emoji": "🚨",
    "text": "cảnh báo: pin người dùng còn 1%",
    "colors": [
      "#C62828",
      "#C62828"
    ],
    "backgroundStart": "#C62828",
    "backgroundEnd": "#C62828",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_e7bbe5edc504effb",
    "group": "Daily & Đời thường",
    "emoji": "🛌",
    "text": "nhiệm vụ hôm nay: nằm im",
    "colors": [
      "#4DB6AC",
      "#4DB6AC"
    ],
    "backgroundStart": "#4DB6AC",
    "backgroundEnd": "#4DB6AC",
    "textColor": "#004D40",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_9da7ca98a2ba5748",
    "group": "Daily & Đời thường",
    "emoji": "💀",
    "text": "mai tính, nay ngủ",
    "colors": [
      "#212121",
      "#212121"
    ],
    "backgroundStart": "#212121",
    "backgroundEnd": "#212121",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_0ac3d11b261ed3a0",
    "group": "Daily & Đời thường",
    "emoji": "💤",
    "text": "offline để hồi sinh",
    "colors": [
      "#80CBC4",
      "#80CBC4"
    ],
    "backgroundStart": "#80CBC4",
    "backgroundEnd": "#80CBC4",
    "textColor": "#004D40",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_2784548b52dbaa93",
    "group": "Daily & Đời thường",
    "emoji": "👋",
    "text": "xin mờii",
    "colors": [
      "#FFCC80",
      "#FFCC80"
    ],
    "backgroundStart": "#FFCC80",
    "backgroundEnd": "#FFCC80",
    "textColor": "#4E342E",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_d97cff319e583055",
    "group": "Daily & Đời thường",
    "emoji": "💗",
    "text": "hé lô cả nhà iu",
    "colors": [
      "#F8BBD0",
      "#F8BBD0"
    ],
    "backgroundStart": "#F8BBD0",
    "backgroundEnd": "#F8BBD0",
    "textColor": "#880E4F",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_9d40144bed7e71b4",
    "group": "Daily & Đời thường",
    "emoji": "😊",
    "text": "cả nhà thấy em cute hong ạ",
    "colors": [
      "#F8BBD0",
      "#F8BBD0"
    ],
    "backgroundStart": "#F8BBD0",
    "backgroundEnd": "#F8BBD0",
    "textColor": "#4A1525",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_b50de4152709366b",
    "group": "Daily & Đời thường",
    "emoji": "🍚",
    "text": "cơm nước gì chưa người đẹp",
    "colors": [
      "#FFE082",
      "#FFE082"
    ],
    "backgroundStart": "#FFE082",
    "backgroundEnd": "#FFE082",
    "textColor": "#4E342E",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_fa56b10980ddc2ce",
    "group": "Daily & Đời thường",
    "emoji": "🥢",
    "text": "ăn nhỏ",
    "colors": [
      "#FFCC80",
      "#FFCC80"
    ],
    "backgroundStart": "#FFCC80",
    "backgroundEnd": "#FFCC80",
    "textColor": "#4E342E",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_257aad5d9be6a716",
    "group": "Daily & Đời thường",
    "emoji": "📸",
    "text": "chụp mới cho ăn",
    "colors": [
      "#FFAB91",
      "#FFAB91"
    ],
    "backgroundStart": "#FFAB91",
    "backgroundEnd": "#FFAB91",
    "textColor": "#3E2723",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_62702e4922194af3",
    "group": "Daily & Đời thường",
    "emoji": "🛕",
    "text": "nhăm nhăm",
    "colors": [
      "#FFE082",
      "#FFE082"
    ],
    "backgroundStart": "#FFE082",
    "backgroundEnd": "#FFE082",
    "textColor": "#4E342E",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_f051cc77a1305ea3",
    "group": "Daily & Đời thường",
    "emoji": "❄️",
    "text": "lạnh thấy mẹ 🥶",
    "colors": [
      "#B3E5FC",
      "#B3E5FC"
    ],
    "backgroundStart": "#B3E5FC",
    "backgroundEnd": "#B3E5FC",
    "textColor": "#01579B",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_2b46b840e820c26d",
    "group": "Chứng nhận của Locket",
    "emoji": "✅",
    "text": "Locket xác nhận bạn cutii",
    "colors": [
      "#0288D1",
      "#0288D1"
    ],
    "backgroundStart": "#0288D1",
    "backgroundEnd": "#0288D1",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_9d4b252c42cc5eab",
    "group": "Chứng nhận của Locket",
    "emoji": "✅",
    "text": "Locket xác nhận bạn xjnh gái",
    "colors": [
      "#FBC02D",
      "#FBC02D"
    ],
    "backgroundStart": "#FBC02D",
    "backgroundEnd": "#FBC02D",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_8635e0a98718bdd6",
    "group": "Chứng nhận của Locket",
    "emoji": "✅",
    "text": "Locket xác nhận bạn đẹp chai",
    "colors": [
      "#0288D1",
      "#0288D1"
    ],
    "backgroundStart": "#0288D1",
    "backgroundEnd": "#0288D1",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_fd94b7a260bed97c",
    "group": "Chứng nhận của Locket",
    "emoji": "✅",
    "text": "Locket xác nhận bạn dangiu",
    "colors": [
      "#EC407A",
      "#EC407A"
    ],
    "backgroundStart": "#EC407A",
    "backgroundEnd": "#EC407A",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_15429b5696b69c7f",
    "group": "Chứng nhận của Locket",
    "emoji": "✅",
    "text": "Đã xác minh bạn là gái đẹp",
    "colors": [
      "#EC407A",
      "#EC407A"
    ],
    "backgroundStart": "#EC407A",
    "backgroundEnd": "#EC407A",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_6d14d4e1da8a2078",
    "group": "Chứng nhận của Locket",
    "emoji": "✅",
    "text": "Đã xác minh bạn là trai đẹp",
    "colors": [
      "#0288D1",
      "#0288D1"
    ],
    "backgroundStart": "#0288D1",
    "backgroundEnd": "#0288D1",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_9ac0fa2422926a3e",
    "group": "Chứng nhận của Locket",
    "emoji": "✅",
    "text": "Đã xác nhận bạn là bé ngoan",
    "colors": [
      "#F48FB1",
      "#F48FB1"
    ],
    "backgroundStart": "#F48FB1",
    "backgroundEnd": "#F48FB1",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  },
  {
    "id": "video_569596545b599de4",
    "group": "Chứng nhận của Locket",
    "emoji": "✅",
    "text": "Locket tuyên dương bạn cute",
    "colors": [
      "#EC407A",
      "#EC407A"
    ],
    "backgroundStart": "#EC407A",
    "backgroundEnd": "#EC407A",
    "textColor": "#FFFFFF",
    "style": "pill",
    "source": "user-video-2026-12-12"
  }
];
const importedIds = new Set(VIDEO_CAPTION_LIBRARY.map(item => item.id));
export const CAPTION_LIBRARY = Object.freeze([
  ...VIDEO_CAPTION_LIBRARY,
  ...LEGACY_CAPTION_LIBRARY.filter(item => !importedIds.has(item.id)),
].map(item => Object.freeze({ ...item, colors: Object.freeze([...item.colors]) })));
