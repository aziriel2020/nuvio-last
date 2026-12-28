set -euo pipefail
cd diagnostics
bt=$(ls -d "$ANDROID_HOME"/build-tools/[0-9]* | sort -V | tail -1)
sdk="$ANDROID_HOME/platforms/android-35/android.jar"
export PATH="$bt:$PATH"
mkdir classes dex
javac --release 11 -cp "$sdk" -d classes PosterProbe.java
d8 --lib "$sdk" --min-api 28 --output dex classes/org/probe/poster/*.class
adb push dex/classes.dex /data/local/tmp/nuviotest.dex
adb shell chmod 444 /data/local/tmp/nuviotest.dex
sleep 35
for attempt in 1 2 3; do
  adb shell 'CLASSPATH=/data/local/tmp/nuviotest.dex app_process /system/bin org.probe.poster.PosterProbe' | tee result.log && break
  adb logcat -d -t 120 | grep -Ei 'lowmemory|killing|fatal exception|PosterProbe' | tail -10 || true
  sleep 15
done
grep -q 'PROBE_DONE' result.log
grep -q 'batchMs=' result.log
