Bus radio songs
===============

Easiest way: add songs from inside the game.
  - Settings -> My songs -> "Add songs" and pick MP3s (or other audio files), or
  - drag audio files from your computer onto the game window.
They are saved in your browser (IndexedDB), stay after a reload, and can be
removed again with the X button in Settings. They never leave your device.

You can also bundle songs with the game: drop .mp3, .ogg, .m4a or .wav files
into this folder and restart `npm run dev`.

In the game press G (or tap the radio button) to cycle:
  Off -> Bus FM (built-in madal + bansuri tune) -> your songs -> Off
Or press the play button next to a song in Settings -> My songs.

The file name is used as the song title, e.g. "Resham Firiri.mp3" -> "Resham Firiri".
Audio files in this folder are ignored by git (they are usually copyrighted).
