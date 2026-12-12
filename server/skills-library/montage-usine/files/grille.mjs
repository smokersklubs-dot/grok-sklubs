export function grid(beats, bpm, fps = 30) {
  if (![bpm, fps].every(n => Number.isFinite(n) && n > 0) || !Array.isArray(beats) || !beats.length) throw Error("Invalid grid")
  let t = 0, prev = 0
  return beats.map(b => {
    if (!Number.isFinite(b) || b <= 0) throw Error("Invalid beat count")
    t += b
    const end = Math.round(t * 60 * fps / bpm)
    if (end <= prev || !Number.isSafeInteger(end)) throw Error("Invalid frame range")
    const shot = {start:prev, end, frames:end-prev}
    prev = end
    return shot
  })
}