set -euo pipefail
cd diagnostics
bt=$(ls -d "$ANDROID_HOME"/build-tools/[0-9]* | sort -V | tail -1)
sdk="$ANDROID_HOME/platforms/android-35/android.jar"
export PATH="$bt:$PATH"
mkdir classes dex
curl -fsSL --retry 2 https://repo.maven.apache.org/maven2/com/caverock/androidsvg/1.4/androidsvg-1.4.jar -o svg.jar
cat >AndroidManifest.xml <<'EOF'
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="org.probe.poster">
<uses-sdk android:minSdkVersion="28" android:targetSdkVersion="35"/>
<uses-permission android:name="android.permission.INTERNET"/>
<application android:label="Poster Probe" android:theme="@android:style/Theme.Material.NoActionBar">
<activity android:name=".PosterProbe" android:exported="true"/>
</application></manifest>
EOF
javac --release 11 -cp "$sdk:svg.jar" -d classes PosterProbe.java
d8 --lib "$sdk" --min-api 28 --output dex classes/org/probe/poster/*.class svg.jar
aapt2 link -I "$sdk" --manifest AndroidManifest.xml -o probe.apk
(cd dex && zip -q ../probe.apk classes.dex)
zipalign -f 4 probe.apk aligned.apk
keytool -genkeypair -keystore ephemeral.jks -alias test -keyalg RSA -storepass android -dname CN=Test -validity 2
apksigner sign --ks ephemeral.jks --ks-pass pass:android aligned.apk
adb install aligned.apk
adb logcat -c
adb shell am start -W -n org.probe.poster/.PosterProbe
for i in $(seq 1 160); do
  adb logcat -d -s PosterProbe:I AndroidRuntime:E > result.log
  if grep -Eq 'PROBE_DONE|FATAL EXCEPTION' result.log; then break; fi
  sleep 3
done
cat result.log
grep -q PROBE_DONE result.log
