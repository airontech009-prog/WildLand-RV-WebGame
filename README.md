WILDLAND — Browser edition

Start the game
  python3 serve.py
  Open the URL printed in the terminal in a modern WebGL browser.
  If port 8000 is busy, the server automatically tries the next available port.
  Set PORT=8001 to choose a starting port. The intro opens the game and displays
  the artwork during startup. The world streams outward during play.

Controls
  WASD move or drive; mouse look; click the world for pointer lock, Esc releases.
  E interact; F driver seat; V camera; Space jump or brake.
  M paper map; click waypoint, Shift-click marker, drag to pan, wheel to zoom.
  Fly view shows the detailed overhead scene near the player. World overview
  returns to the wider relief map. Road numbers identify paved routes.
  Shift+G settings; F1 controls; C inventory; N journal; K character/RV studio.
  Settings > Themes offers Classic Wildland and six glass finishes.
  Settings > Graphics adjusts Matrix fog from Off to Dense.
  T flashlight; L headlights; B high/low beam; I cabin lights.
  Y cockpit radio and fuse; U toggles roof-mounted auxiliary lights.
  Escape opens the pause map and navigation tabs.
  Awning bulbs and warm lights activate when the awning is extended.
  O awning; Q side door; J leveling jacks; G driving range; 1–3 switch character.
  At the RV door press E to enter. Approach the stove, TV, fireplace, couch or
  bed and press E. Couch options include sitting, folding out and sleeping.

Multiplayer
  Choose Multiplayer on the title menu to generate a host code or join a room.
  Open multiplayer in settings for chat. In Audio, enable the microphone and
  select proximity or radio. Proximity volume fades with distance. Each player
  must grant microphone permission. Use localhost or HTTPS for microphone
  access. PeerJS signaling and peer connections require internet access; network
  restrictions can prevent connections. Voice needs a two-client test.

Graphics and media
  Settings offer Low through Max with resolution scaling and Matrix fog.
  The night sky uses a generated HDR panorama and environment lighting. Browser WebGL does
  not expose NVIDIA DLSS. The TV
  offers generated channels and can play a video selected from this device.
  Local video is not distributed to other players. The TV also accepts a
  YouTube video link or ID. The embedded player is projected onto the cabin
  screen. Each player opts in to playback. Internet access and the video's
  embedding permissions are required. Playback position is not synchronized.
  Spoken game cues use the browser's speech synthesis voices when available.

Sound
  Intro and loading music begins after a click or keypress, as required by
  browser autoplay rules. In game, Settings > Audio adjusts master, music,
  ambience and effects. Night insects, daytime birds, wind, rain, shoreline
  water, footsteps, tire noise and campfire crackles respond to the scene.
  The cockpit radio has three original procedural stations. RV radio and
  lighting state is shared with the crew. Voice remains a separate opt-in.
  Ambience loops are original generated WAV files in the project folder. Regenerate
  them with node generate_wildland_audio.cjs if desired.

Project layout
  All files live directly in the Wildland folder. index.html is the only
  HTML entry point. Keep the JavaScript, CSS, audio, images, models, decoder
  and other files alongside it.
  asset-index.js lists optional assets for static hosting. Run serve.py to
  refresh it after adding files, then commit the updated list.
  The bundled motorhome is rv.glb. Optional character GLBs may be named
  alex.glb, maya.glb and sam.glb and placed in the same folder.

Static hosting
  Serve the repository root over HTTP or HTTPS. GitHub Pages can serve
  index.html and its relative resources directly. Multiplayer and YouTube
  require internet access. Browser audio starts after a user gesture.
