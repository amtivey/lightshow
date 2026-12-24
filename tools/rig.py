"""Estimate joints offline. Bake a signed movement vector per contour vertex."""
import cv2 as cv
import numpy as np
from mediapipe.tasks.python import BaseOptions, vision
import mediapipe as mp


def skeletons(frames, model):
    options = vision.PoseLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=model),
        running_mode=vision.RunningMode.VIDEO,
        min_pose_detection_confidence=.3, min_pose_presence_confidence=.3)
    samples = []
    with vision.PoseLandmarker.create_from_options(options) as tracker:
        for i, paths in enumerate(frames):
            image = cv.fillPoly(np.full((540, 360, 3), 200, np.uint8), paths,
                                (15, 10, 10), shift=2)
            result = tracker.detect_for_video(
                mp.Image(image_format=mp.ImageFormat.SRGB, data=image), i*20)
            samples.append([[pt.x*360, pt.y*540, pt.visibility]
                            for pt in result.pose_landmarks[0]]
                           if result.pose_landmarks else np.zeros((33, 3)))
    # Bridge brief occlusions and smooth the whole loop, including the seam.
    joints = np.array(samples)
    for joint in range(11, 29):
        good = joints[:, joint, 2] > .55
        if not good.any():
            continue
        for axis in (0, 1):
            values = joints[:, joint, axis]
            values[:] = np.interp(np.arange(len(values)), np.flatnonzero(good),
                                  values[good], period=len(values))
    return sum(w*np.roll(joints, i, axis=0) for i, w in
               enumerate([1, 2, 3, 4, 5, 4, 3, 2, 1], -4))/25


def movement(points, joints):
    xy = points/4
    hips = joints[23:25, :2].mean(axis=0)
    shoulders = joints[11:13, :2].mean(axis=0)
    # Rock from the pelvis, bend through the knees, keep planted feet fixed.
    y = xy[:, 1]
    planted = np.clip((490-y)/175, 0, 1)
    spine = np.clip((hips[1]-y)/max(70, hips[1]-shoulders[1]), 0, 1)
    delta = np.column_stack((planted*(10-16*spine), planted*(7+3*spine)))
    for side in (0, 1):
        shoulder, elbow, wrist = joints[11+side:17:2, :2]
        confidence = joints[13+side:17:2, 2].min()
        # Rotate an exposed arm at the shoulder and flex the forearm at the
        # elbow. Fade the motion near the torso or when tracking is uncertain.
        sign = np.sign(wrist[0]-shoulders[0])
        free = np.clip((abs(wrist[0]-shoulders[0])-40)/40, 0, 1)
        free *= np.clip((confidence-.5)*3, 0, 1)
        outside = np.clip(((xy[:, 0]-shoulders[0])*sign-28)/37, 0, 1)
        weight = free*outside*np.clip((hips[1]+45-y)/88, 0, 1)
        for pivot, end, angle in [(shoulder, elbow, -.15), (elbow, wrist, -.18)]:
            axis = end-pivot
            extent = np.clip(((xy-pivot)@axis)/max(100, axis@axis)*2, 0, 1)
            offset = (xy-pivot)[:, ::-1]*[-1, 1]
            delta += offset*(sign*angle*weight*extent)[:, None]
    return np.clip(np.rint(delta), -30, 30).astype(int)
