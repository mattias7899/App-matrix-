#!/usr/bin/env python3
"""
depth_bridge.py - stuurt de beelden van een dieptecamera naar de projection-mapping-app.

De app (in de browser) kan zelf geen Kinect of RealSense uitlezen. Dit kleine hulpprogramma
doet dat wel en stuurt elke paar honderdste seconde een dieptebeeld (afstand in millimeter per
pixel, verkleind tot ongeveer 160 x 120) via een WebSocket op deze computer:

    ws://127.0.0.1:8765

Gebruik
    python depth_bridge.py                     probeert alle camera's, de eerste die werkt
    python depth_bridge.py --camera realsense  Intel RealSense      (pip install pyrealsense2)
    python depth_bridge.py --camera azure      Azure Kinect / Femto (pip install pyk4a)
    python depth_bridge.py --camera kinect2    Kinect v2 (Xbox One) (pip install pylibfreenect2)
    python depth_bridge.py --camera kinect1    Kinect v1 (Xbox 360) (pip install freenect)
    python depth_bridge.py --camera openni     OpenNI2-camera's, o.a. Orbbec Astra (pip install primesense)
    python depth_bridge.py --camera simulate   geen camera: nagebootste mensen die rondlopen (om te testen)

Alleen de Python-standaardbibliotheek is nodig voor de verbinding zelf; voor een echte camera
het pakket hierboven (plus numpy, dat die pakketten meebrengen).

Formaat van een bericht (binair, little-endian):
    "PMD1"  uint16 breedte  uint16 hoogte  uint16 0  daarna breedte x hoogte uint16 diepte (mm, 0 = onbekend)
Daarnaast tekstberichten in JSON: {"info": "..."} of {"error": "..."}.
"""

import argparse
import base64
import hashlib
import json
import math
import random
import socket
import struct
import sys
import threading
import time

GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
TARGET_WIDTH = 160


# ---------------------------------------------------------------- WebSocket (RFC 6455, server side)

def ws_frame(payload, opcode):
    head = bytes([0x80 | opcode])
    n = len(payload)
    if n < 126:
        head += bytes([n])
    elif n < 65536:
        head += bytes([126]) + struct.pack(">H", n)
    else:
        head += bytes([127]) + struct.pack(">Q", n)
    return head + payload


class Client:
    def __init__(self, conn, addr):
        self.conn = conn
        self.addr = addr
        self.alive = True
        self.lock = threading.Lock()

    def send(self, payload, opcode=0x2):
        if not self.alive:
            return
        try:
            with self.lock:
                self.conn.sendall(ws_frame(payload, opcode))
        except OSError:
            self.alive = False

    def send_json(self, obj):
        self.send(json.dumps(obj).encode("utf-8"), 0x1)


def read_exact(conn, n):
    buf = b""
    while len(buf) < n:
        chunk = conn.recv(n - len(buf))
        if not chunk:
            raise ConnectionError("closed")
        buf += chunk
    return buf


def handshake(conn):
    data = b""
    while b"\r\n\r\n" not in data:
        chunk = conn.recv(4096)
        if not chunk or len(data) > 65536:
            return False
        data += chunk
    headers = {}
    for line in data.decode("latin-1").split("\r\n")[1:]:
        if ":" in line:
            k, v = line.split(":", 1)
            headers[k.strip().lower()] = v.strip()
    key = headers.get("sec-websocket-key")
    if not key:
        conn.sendall(b"HTTP/1.1 400 Bad Request\r\nContent-Type: text/plain\r\n\r\nDit is de WebSocket van depth_bridge.py; open de projection-mapping-app.\r\n")
        return False
    accept = base64.b64encode(hashlib.sha1((key + GUID).encode()).digest()).decode()
    conn.sendall(
        (
            "HTTP/1.1 101 Switching Protocols\r\n"
            "Upgrade: websocket\r\nConnection: Upgrade\r\n"
            "Sec-WebSocket-Accept: " + accept + "\r\n\r\n"
        ).encode()
    )
    return True


def reader(client):
    """Reads (and ignores) what the browser sends; answers ping, notices close."""
    conn = client.conn
    try:
        while client.alive:
            b1, b2 = read_exact(conn, 2)
            opcode = b1 & 0x0F
            n = b2 & 0x7F
            if n == 126:
                n = struct.unpack(">H", read_exact(conn, 2))[0]
            elif n == 127:
                n = struct.unpack(">Q", read_exact(conn, 8))[0]
            mask = read_exact(conn, 4) if b2 & 0x80 else b"\0\0\0\0"
            payload = bytes(c ^ mask[i % 4] for i, c in enumerate(read_exact(conn, n))) if n else b""
            if opcode == 0x8:
                client.send(b"", 0x8)
                break
            if opcode == 0x9:
                client.send(payload, 0xA)
    except (OSError, ConnectionError, ValueError):
        pass
    client.alive = False
    try:
        conn.close()
    except OSError:
        pass


class Server:
    def __init__(self, host, port):
        self.clients = []
        self.lock = threading.Lock()
        self.info = ""
        self.sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.sock.bind((host, port))
        self.sock.listen(8)
        threading.Thread(target=self.accept_loop, daemon=True).start()

    def accept_loop(self):
        while True:
            try:
                conn, addr = self.sock.accept()
            except OSError:
                return
            threading.Thread(target=self.serve, args=(conn, addr), daemon=True).start()

    def serve(self, conn, addr):
        conn.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        try:
            if not handshake(conn):
                conn.close()
                return
        except OSError:
            return
        client = Client(conn, addr)
        if self.info:
            client.send_json({"info": self.info})
        with self.lock:
            self.clients.append(client)
        print("App verbonden (%s)" % addr[0], flush=True)
        reader(client)
        print("App losgekoppeld (%s)" % addr[0], flush=True)

    def broadcast(self, payload):
        with self.lock:
            self.clients = [c for c in self.clients if c.alive]
            clients = list(self.clients)
        for c in clients:
            c.send(payload)
        return len(clients)


# ---------------------------------------------------------------- frames

def encode(w, h, depth_bytes):
    return b"PMD1" + struct.pack("<HHH", w, h, 0) + depth_bytes


def encode_numpy(arr):
    """uint16 depth image (mm) of any size → message, scaled down to about TARGET_WIDTH."""
    import numpy as np

    h, w = arr.shape[:2]
    step = max(1, int(round(w / TARGET_WIDTH)))
    small = np.ascontiguousarray(arr[::step, ::step], dtype="<u2")
    return encode(small.shape[1], small.shape[0], small.tobytes())


# ---------------------------------------------------------------- cameras

class Simulated:
    """Floor 2.5 m below the camera, a few 'people' (1.0-1.7 m) walking around."""

    name = "Simulatie (geen camera)"

    def __init__(self, w=160, h=120):
        self.w, self.h = w, h
        self.people = [
            {"x": random.uniform(20, w - 20), "y": random.uniform(20, h - 20), "a": random.uniform(0, 6.3), "r": random.uniform(6, 10), "hgt": random.uniform(1000, 1700)}
            for _ in range(3)
        ]

    def read(self):
        w, h = self.w, self.h
        floor = 2500
        depth = [floor] * (w * h)
        for p in self.people:
            p["a"] += random.uniform(-0.25, 0.25)
            p["x"] = min(w - 5, max(5, p["x"] + math.cos(p["a"]) * 1.2))
            p["y"] = min(h - 5, max(5, p["y"] + math.sin(p["a"]) * 1.2))
            if p["x"] in (5, w - 5) or p["y"] in (5, h - 5):
                p["a"] += math.pi
            r = p["r"]
            for y in range(max(0, int(p["y"] - r)), min(h, int(p["y"] + r) + 1)):
                for x in range(max(0, int(p["x"] - r)), min(w, int(p["x"] + r) + 1)):
                    d = math.hypot(x - p["x"], y - p["y"]) / r
                    if d < 1:
                        v = floor - int(p["hgt"] * (1 - d * d * 0.5))
                        i = y * w + x
                        if v < depth[i]:
                            depth[i] = v
        time.sleep(1 / 20)
        return encode(w, h, struct.pack("<%dH" % (w * h), *depth))

    def close(self):
        pass


class RealSense:
    name = "Intel RealSense"

    def __init__(self):
        import pyrealsense2 as rs

        self.rs = rs
        self.pipe = rs.pipeline()
        cfg = rs.config()
        cfg.enable_stream(rs.stream.depth, 640, 480, rs.format.z16, 30)
        profile = self.pipe.start(cfg)
        self.scale_mm = profile.get_device().first_depth_sensor().get_depth_scale() * 1000.0

    def read(self):
        import numpy as np

        frames = self.pipe.wait_for_frames()
        d = np.asanyarray(frames.get_depth_frame().get_data())
        if abs(self.scale_mm - 1.0) > 1e-3:
            d = (d.astype("float32") * self.scale_mm).clip(0, 65535).astype("uint16")
        return encode_numpy(d)

    def close(self):
        self.pipe.stop()


class AzureKinect:
    name = "Azure Kinect / Orbbec Femto"

    def __init__(self):
        from pyk4a import PyK4A

        self.k4a = PyK4A()
        self.k4a.start()

    def read(self):
        cap = self.k4a.get_capture()
        if cap.depth is None:
            return None
        return encode_numpy(cap.depth)

    def close(self):
        self.k4a.stop()


class Kinect1:
    name = "Kinect v1 (Xbox 360)"

    def __init__(self):
        import freenect

        self.fn = freenect
        if freenect.sync_get_depth(format=freenect.DEPTH_MM) is None:
            raise RuntimeError("geen Kinect v1 gevonden")

    def read(self):
        r = self.fn.sync_get_depth(format=self.fn.DEPTH_MM)
        return encode_numpy(r[0]) if r else None

    def close(self):
        self.fn.sync_stop()


class Kinect2:
    name = "Kinect v2 (Xbox One)"

    def __init__(self):
        from pylibfreenect2 import Freenect2, SyncMultiFrameListener, FrameType

        self.fn = Freenect2()
        if self.fn.enumerateDevices() == 0:
            raise RuntimeError("geen Kinect v2 gevonden")
        self.dev = self.fn.openDefaultDevice()
        self.listener = SyncMultiFrameListener(FrameType.Depth)
        self.dev.setIrAndDepthFrameListener(self.listener)
        self.dev.startStreams(rgb=False, depth=True)
        self.FrameType = FrameType

    def read(self):
        frames = self.listener.waitForNewFrame()
        try:
            d = frames[self.FrameType.Depth].asarray().copy()  # float32 mm, 512 x 424
        finally:
            self.listener.release(frames)
        return encode_numpy(d.clip(0, 65535).astype("uint16"))

    def close(self):
        self.dev.stop()
        self.dev.close()


class OpenNI:
    name = "OpenNI2-camera"

    def __init__(self):
        from primesense import openni2

        openni2.initialize()
        self.openni2 = openni2
        self.dev = openni2.Device.open_any()
        self.stream = self.dev.create_depth_stream()
        self.stream.start()

    def read(self):
        import numpy as np

        f = self.stream.read_frame()
        d = np.frombuffer(f.get_buffer_as_uint16(), dtype=np.uint16).reshape(f.height, f.width)
        return encode_numpy(d)

    def close(self):
        self.stream.stop()
        self.openni2.unload()


CAMERAS = {"realsense": RealSense, "azure": AzureKinect, "kinect2": Kinect2, "kinect1": Kinect1, "openni": OpenNI, "simulate": Simulated}


def open_camera(choice):
    order = ["realsense", "azure", "kinect2", "kinect1", "openni"] if choice == "auto" else [choice]
    errors = []
    for key in order:
        try:
            cam = CAMERAS[key]()
            return cam, errors
        except Exception as exc:  # missing package or no device
            errors.append("%s: %s" % (key, exc))
    return None, errors


def main():
    ap = argparse.ArgumentParser(description="Dieptecamera -> projection-mapping-app (WebSocket)")
    ap.add_argument("--camera", choices=["auto"] + list(CAMERAS), default="auto")
    ap.add_argument("--host", default="127.0.0.1", help="standaard alleen deze computer")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--fps", type=float, default=20.0, help="maximaal aantal beelden per seconde")
    ap.add_argument("--frames", type=int, default=0, help="stop na zoveel beelden (voor tests; 0 = nooit)")
    args = ap.parse_args()

    cam, errors = open_camera(args.camera)
    if cam is None:
        print("Geen dieptecamera gevonden:", file=sys.stderr)
        for e in errors:
            print("  - " + e, file=sys.stderr)
        print("Installeer het pakket voor jouw camera (zie bovenaan dit bestand) of test met --camera simulate.", file=sys.stderr)
        return 1

    server = Server(args.host, args.port)
    server.info = "Dieptecamera: %s" % cam.name
    print("%s - de app kan verbinden met ws://%s:%d   (stoppen: Ctrl+C)" % (server.info, args.host, args.port), flush=True)
    sent = 0
    gap = 1.0 / max(1.0, args.fps)
    try:
        while True:
            t0 = time.time()
            msg = cam.read()
            if msg:
                server.broadcast(msg)
                sent += 1
                if args.frames and sent >= args.frames:
                    break
            rest = gap - (time.time() - t0)
            if rest > 0:
                time.sleep(rest)
    except KeyboardInterrupt:
        pass
    finally:
        cam.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
