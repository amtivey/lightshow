"""Trace Pexels 7669041 and 19192489 into Luma's vector dance loop.
Run from the repo root with Python, mediapipe, opencv-contrib-python and numpy.
Pass both portrait MP4s in that order, then the MediaPipe pose model. No footage is needed at runtime.
"""
from rig import skeletons, movement
import sys
from pathlib import Path
import cv2 as cv
import numpy as np

WIDTH, HEIGHT, PAD = 540, 960, 96
cv.setNumThreads(4)


def studio(frame):
    red = cv.resize(frame[:, :, 2], (WIDTH, HEIGHT), interpolation=cv.INTER_AREA)
    # The black side borders and the floor are not part of the hand.
    red[:, :3] = red[:, 3:4]
    red[:, -3:] = red[:, -4:-3]
    mask = cv.GaussianBlur(red, (5, 5), 1.1) < 82
    # Suppress the dark floor reflection.
    mask[920:] &= red[920:] < 64
    mask[938:] = False
    mask = cv.copyMakeBorder(mask.astype(np.uint8)*255, 0, 0, PAD, PAD, cv.BORDER_CONSTANT)
    # At the portrait frame edges complete the narrow wrist along its tangent.
    for side in (1, -1):
        view = mask[:, ::side]
        ys = np.where(view[:800, PAD])[0]
        if len(ys) < 5:
            continue
        prev = np.where(view[:800, PAD+28])[0]
        if not len(prev):
            continue
        y = ys.mean()
        slope = np.clip((y-prev.mean())/28, -1.25, 1.25)
        # Round the palm and continue the fingers along the forearm.
        width = len(ys)/np.hypot(1, slope)
        length = np.clip((width-4)*2.4, 0, 61)
        angle = np.arctan(slope)
        direction = np.array([-np.cos(angle), np.sin(angle)])
        normal = np.array([direction[1], -direction[0]])
        hand = view.copy()
        tip = np.array([PAD, y])+direction*length
        root = np.array([PAD+3, y-3*slope])
        radius = np.clip(width*.40, 3, 12)
        wrist = root+(tip-root)*.28
        palm = root+(tip-root)*.58+normal*radius*.18
        def stroke(a, b, thickness):
            cv.line(hand, np.rint(a).astype(int), np.rint(b).astype(int), 255, max(2, round(thickness)))
        stroke(root, wrist, radius*1.68)
        stroke(wrist, palm, radius*2.1)
        for finger in range(4):
            offset = finger-1.5
            knuckle = palm+normal*offset*radius*.50
            end = tip+normal*(offset*.84+.44)*radius-direction*offset**2*length*.07
            stroke(knuckle, end, radius*.49)
        stroke(wrist, palm-normal*radius*1.58, radius*.62)
        view[:, :PAD+2] = hand[:, :PAD+2]
    return cv.GaussianBlur(mask, (11, 11), 2.1)


def red_stage(frame):
    red = cv.resize(frame[:, :, 2], (WIDTH, HEIGHT), interpolation=cv.INTER_AREA)
    limit = np.interp(np.arange(HEIGHT), [0, 600, 740, 820, 845], [72, 68, 45, 28, 21])
    mask = (red < limit[:, None]).astype(np.uint8)*255
    mask[:90] = mask[840:] = 0
    # Keep the performer and discard dark corners and reflections.
    count, labels, stats, _ = cv.connectedComponentsWithStats(mask)
    mask = (labels == 1+stats[1:, cv.CC_STAT_AREA].argmax()).astype(np.uint8)*255
    mask = cv.copyMakeBorder(mask, 0, 0, PAD, PAD, cv.BORDER_CONSTANT)
    return cv.GaussianBlur(mask, (5, 5), 1.2)


# Warp both silhouettes towards each other before thresholding. This retains
# thin moving limbs that would disappear in a straight dissolve.
flow = cv.DISOpticalFlow_create(cv.DISOPTICAL_FLOW_PRESET_FAST)
grid = np.indices((HEIGHT, WIDTH+2*PAD), dtype=np.float32)[::-1].transpose(1, 2, 0)


def between(a, b, fraction):
    ab = flow.calc(a, b, None)
    ba = flow.calc(b, a, None)
    left = cv.remap(a, grid-fraction*ab, None, cv.INTER_LINEAR)
    right = cv.remap(b, grid-(1-fraction)*ba, None, cv.INTER_LINEAR)
    return cv.addWeighted(left, 1-fraction, right, fraction, 0)


alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'


def contours_for(frame, red):
    contours, _ = cv.findContours(cv.threshold(frame, 127, 255, cv.THRESH_BINARY)[1],
                                 cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE)
    paths = []
    for contour in contours:
        if cv.contourArea(contour) < 45:
            continue
        points = cv.approxPolyDP(contour, .86, True).reshape(-1, 2)
        if len(points) < 3:
            continue
        # Quarter-pixel coordinate pairs. Even-odd filling preserves holes.
        origin, scale = ((PAD+250, 834), .67) if red else ((WIDTH/2+PAD, 938), 514/938)
        coords = np.rint(((points-origin)*scale+[180, 514])*4)
        assert coords.min() >= 0 and coords.max() < 4096
        paths.append(coords.astype(np.int32))
    return paths


def encode(paths, joints, red):
    encoded = []
    for points in paths:
        # Smooth the elbow outline without rounding off fingertips.
        xy = points/4
        for elbow in joints[13:15]:
            distance = np.linalg.norm(xy-elbow[:2], axis=1)
            weight = np.clip((32-distance)/14, 0, 1)*elbow[2]
            for _ in range(3):
                neighbors = (np.roll(xy, -1, axis=0)+np.roll(xy, 1, axis=0))/2
                xy += np.clip(neighbors-xy, -2, 2)*weight[:, None]*.54
        coords = np.rint(xy*4).astype(int)
        offsets = movement(coords, joints)
        encoded.append(''.join(alphabet[x//64]+alphabet[x%64]+alphabet[y//64]+alphabet[y%64]
                               +alphabet[dx+32]+alphabet[dy+32]
                               for (x, y), (dx, dy) in zip(coords, offsets)))
    return ('stageFrame' if red else 'danceFrame') + '("' + '.'.join(encoded) + '")'


def trace(filename, red):
    start, end, fps = (36, 251, 24) if red else (140, 525, 30)
    matte = red_stage if red else studio
    cap = cv.VideoCapture(filename)
    if not cap.isOpened() or abs(cap.get(cv.CAP_PROP_FPS)-fps) > .1:
        raise ValueError('Unexpected frame rate')
    frames = []
    for i in range(end+6):
        ok, frame = cap.read()
        if not ok:
            raise ValueError('Incomplete clip')
        if i >= start-6:
            frames.append(matte(frame))
    count = end-start
    for i in range(12):
        t = (i+1)/13
        frames[i] = between(frames[count+i], frames[i], t*t*(3-2*t))
    loop = frames[:count]
    lines = []
    for i, frame in enumerate(loop):
        lines.append(contours_for(frame, red))
        lines.append(contours_for(between(frame, loop[(i+1)%count], .5), red))
    poses = skeletons(lines, sys.argv[3])
    return [encode(frame, pose, red) for frame, pose in zip(lines, poses)]


def main():
    lines = ['// Generated by tools/trace.py. See README.md for credits.']
    lines.extend(trace(sys.argv[1], False))
    lines.extend(trace(sys.argv[2], True))
    Path('web/pose.js').write_text('\n'.join(lines)+'\n', encoding='ascii')


if __name__ == '__main__':
    main()
