# Flight Arcade

Twenty offline games in one page.

- Solo: Sudoku, Solitaire, Reversi, Word Search, Block Puzzle, Pixel Logic, Color Flood, Merge, Mines, Four in a Row, Pairs, Slide Puzzle, Snake, Sky Run and Brick Breaker.
- Two players, pass and play: Chess, Checkers, Dots and Boxes, Tic-Tac-Toe (classic and ultimate) and Mancala. Four in a Row and Reversi also have a 2-player mode.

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
