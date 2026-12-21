# Flight Arcade

Twenty-six offline games in one page, styled like a neon arcade.

- Arcade rewards: every game pays pretend tokens (they can't be bought and are never real money). Wins spin a bonus multiplier reel (up to ×10), losses still get a consolation prize, and big payouts burst into a BIG WIN / MEGA WIN / JACKPOT celebration with a coin shower. A Lucky Spin prize wheel gives a free spin every 15 minutes; treasure chests come from rank-ups, the wheel and the shop; a daily streak calendar pays more each day; and a different Happy Hour game pays double tokens every hour.
- Sky Slots: a five-reel, ten-line slot machine played with tokens, with wilds, bonus coins that trigger free spins at double pay, a progressive jackpot for five wilds, autoplay and turbo. It pays back about 96% of tokens on average.
- Prize Shop: spend tokens on six colour themes (Neon Arcade, Sunset Strip, Deep Ocean, Retro CRT, Gold Rush, Candy Pop), extra spins and chests.
- Sound effects are synthesised in the page, with a mute button in Sky Slots.

- Flight Log: every game earns XP. Climb 18 ranks (from Seatbelt Fumbler to Orbital Overachiever), unlock 28 achievements, and fly a 16-hour round-the-world route where every 30 minutes of play reveals a fun fact about the place below. Wins and losses get a cheeky one-liner.
- Learning: Brainy Skies (trivia with Captain Quiz, 250 questions in 10 topics, each with an explanation; Classic, Lightning and Survival modes), Word Hunch (guess the five-letter word, with a daily word), Math Dash (60-second mental-maths sprint and a daily maths trick) and Flag Quest (flags and capitals of 66 countries, with a passport to fill).

- Adventure: Critter Quest, an original creature-collecting game. A town, villagers, signs and a rival on the Cloud Isles; 17 critters to catch, evolve and record in the Dex; type effects and status conditions in turn-based battles; trainers who spot you; a Critter Center with healing, a shop and storage; three badges and a Sky Champion. The graphics use a handheld-console pixel-art style: an animated tile set with swaying grass, water with shoreline foam and drifting cloud shadows; outlined character sprites with walk cycles; and battle scenes with parallax backgrounds, a drifting camera, silhouette intros and pixel particle effects. An HD-2D lighting layer sits on top of the pixel art: an 8-minute day and night cycle with sunsets, glowing windows, a lantern glow at night, fireflies, sun rays, sparkling water, passing rain and petal showers, and tilt-shift depth blur. Battles get matching light, spotlights and floating light motes. The Dex gives a real-world nature fact and a joke for every critter. All of the art is generated in code. Chiptune music and sound effects are synthesised in the page, with a mute button. Progress saves automatically.
- Solo: Sudoku, Solitaire (Draw 1 or Draw 3), Reversi, Word Search, Block Puzzle, Pixel Logic, Color Flood, Merge, Mines, Four in a Row, Pairs, Slide Puzzle, Snake, Sky Run and Brick Breaker.
- Two players, pass and play: Chess, Checkers, Dots and Boxes, Tic-Tac-Toe (classic and ultimate) and Mancala. Four in a Row and Reversi also have a 2-player mode.
- Motion: tiles slide, cards fly, chess and checkers pieces glide, wins get confetti and a buzz. All animation turns off when the device asks for reduced motion.

- `index.html`: the whole game, no dependencies. Open it in any browser.
- `FlightArcade.apk`: Android app (Android 7+). Sideload it: tap the file, allow installs from that source, then install.
- `android/`: source of the Android app, a full-screen WebView that loads `index.html` from the app's assets.

## Rebuilding the APK (Android SDK build-tools 35, platform 35)

```sh
mkdir -p build/res build/classes build/dex assets && cp ../index.html assets/
aapt2 compile --dir res -o build/res/
aapt2 link -I $ANDROID_HOME/platforms/android-35/android.jar --manifest AndroidManifest.xml -A assets -o build/base.apk --java build/gen build/res/*.flat
javac -source 11 -target 11 -classpath $ANDROID_HOME/platforms/android-35/android.jar -d build/classes build/gen/com/flightarcade/app/R.java src/com/flightarcade/app/MainActivity.java
d8 --min-api 24 --lib $ANDROID_HOME/platforms/android-35/android.jar --output build/dex $(find build/classes -name '*.class')
cp build/base.apk build/unsigned.apk && (cd build/dex && zip -q ../unsigned.apk classes.dex)
zipalign -f -p 4 build/unsigned.apk build/aligned.apk
apksigner sign --ks your-key.jks --out FlightArcade.apk build/aligned.apk
```

Run these from `android/`.
