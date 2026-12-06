# Dieptecamera-hulpprogramma

`depth_bridge.py` leest een dieptecamera uit en stuurt de beelden naar de app
(`ws://127.0.0.1:8765`). De app zelf draait in de browser en kan dat niet rechtstreeks.

1. Installeer Python 3 (python.org; vink bij Windows "Add Python to PATH" aan).
2. Installeer het pakket voor je camera, bijvoorbeeld voor een RealSense:
   `pip install pyrealsense2`
   (Azure Kinect: `pyk4a` · Kinect v2: `pylibfreenect2` · Kinect v1: `freenect` · Orbbec/OpenNI: `primesense`)
3. Start: `python depth_bridge.py` (of `--camera realsense` enz.).
   Zonder camera testen: `python depth_bridge.py --camera simulate`.
4. In de app: kies bij een interactief vlak **Dieptecamera** en klik **Instellen…**.
   Daar zie je het dieptebeeld; leg de vier hoeken van het beamerbeeld erop.
