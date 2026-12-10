Recorded conductor voice (optional)
===================================

By default every line plays a pre-made clip in tts/ (real Nepali neural voices,
made by `npm run voices` from the lines in src/game/conductor.ts; re-run it after
editing lines, add --force to remake all). Only if a clip is missing does the
browser's text-to-speech step in. Subtitles always show.

Your own recordings beat both: drop clips here (.mp3, .ogg, .m4a or .wav) and
restart `npm run dev`. Real khalasi / passenger voices are the most authentic.

Lines without a place name: <line>.mp3
  jaam.mp3          "Jaam jaam! Hunchha, jaam!"   (bus pulls away)
  boarding.mp3      "Bhitra jaanus, pachhadi khali chha!"
  breakend.mp3      "Hidnus hidnus, gaadi chhutyo!"
  breakover.mp3     "Sabai aaipuge? La jaam!"
  hardbrake.mp3     "Sustari dai, sustari!"
  bump.mp3          "Oho! Hernus na dai!"
  hungry.mp3        (passenger) "Dai, bhok lagyo! Khana kahile?"
  musicask.mp3      (passenger) "Dai, geet bajaunus na!"
  musiclike.mp3     (passenger) "Waah, kasto ramro geet!"
  hardturn.mp3      (passenger) "Bistarai chalaunus na!"
  leftbehind.mp3    (passenger) "E dai! Parkhanus!"

Lines that say a place: <line>-<place>.mp3  (place = lowercase, spaces -> dashes,
anything in brackets dropped: "Pokhara (Prithvi Chowk)" -> pokhara, "Abu Khaireni" -> abu-khaireni)
  approach-muglin.mp3     "Muglin jharne kohi? Muglin!"
  arrive-muglin.mp3       "Muglin aayo, Muglin! Jharne manchhe jharnus!"
  breaktea-dumre.mp3      "La hai, Dumre aayo! Chiya khana jharnus, pandhra minet!"
  breakkhana-muglin.mp3   "La hai, Muglin aayo! Khana khane jharnus, aadha ghanta!"
  breaksnack-malekhu.mp3
  depart-kalanki.mp3      (named after the DESTINATION) "Kalanki, Kalanki! Aaunus aaunus!"
  final-kalanki.mp3       "Kalanki aaipugyo! Sabai jharnus!"
  missed-<place>.mp3      (passenger)

A place line with no matching clip falls back to text-to-speech.
