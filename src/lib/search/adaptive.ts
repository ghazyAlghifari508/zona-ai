const EXPLICIT_SEARCH_INTENT_RE =
  /\b(cari|search|riset|research|google|browse|web|internet|online|sumber|source|dokumentasi|docs|terbaru|terkini|latest|berita|news|hari ini|today|cek|periksa)\b|https?:\/\//i

const GREETING_ONLY_RE =
  /^(halo|hai|hi|hey|hello|helo|pagi|siang|sore|malam|selamat\s+(pagi|siang|sore|malam)|assalamu'?alaikum|apa\s+kabar|kabarnya\s+bagaimana|how\s+are\s+you|terima\s+kasih|makasih|thanks|thank\s+you|oke|ok|okay|sip|siap|mantap|baik|ya|yap|yes|no|tidak|tidak\s+apa-?apa|sama-?sama|permisi)([\s,!?.]+(apa\s+kabar|kabarnya|ya|dong|nih|kak|min|bot|zonallm|teman|bro|sis|semua|selamat\s+(pagi|siang|sore|malam)))*[\s,!?.]*$/i

const SIMPLE_ARITHMETIC_RE =
  /^(berapa(\s+hasil(\s+dari)?)?|hitung|what\s+is|calculate)?\s*\d+(?:[.,]\d+)?(?:\s*[+\-*/×÷x^%]\s*\d+(?:[.,]\d+)?)+(\s+(berapa|sama\s+dengan|=))?[\s?.!]*$/i

export function shouldExecuteWebSearch(
  prompt: string,
  enableWebSearch: boolean,
): boolean {
  if (!enableWebSearch) return false
  const trimmed = prompt.trim()
  if (!trimmed) return false
  if (EXPLICIT_SEARCH_INTENT_RE.test(trimmed)) return true
  if (trimmed.length <= 64 && GREETING_ONLY_RE.test(trimmed)) return false
  if (trimmed.length <= 48 && SIMPLE_ARITHMETIC_RE.test(trimmed)) return false
  return true
}
