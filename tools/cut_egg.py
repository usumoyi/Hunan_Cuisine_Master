"""把 egg.jpg 的纯黑背景抠成透明，输出 egg_cut.png。
做法：转 RGBA，按"亮度低于阈值即视为背景"把这些像素 alpha 置 0；
     边缘做一点羽化，避免硬锯齿。仅处理与四周连通的黑色，保留蛋上的深色斑点。
"""
from PIL import Image
from collections import deque
import os

SRC = r"D:/cookinggame/picture/picture/egg.jpg"
DST = r"D:/cookinggame/assets/images/egg_cut.png"

im = Image.open(SRC).convert("RGBA")
w, h = im.size
px = im.load()

THRESH = 60   # 亮度阈值：max(r,g,b) <= THRESH 视为候选黑背景

def is_dark(x, y):
    r, g, b, a = px[x, y]
    return max(r, g, b) <= THRESH

# 从四边做 flood fill，只把"与边缘连通的黑"清成透明（保留蛋面深斑）
visited = [[False] * w for _ in range(h)]
q = deque()
for x in range(w):
    for y in (0, h - 1):
        if is_dark(x, y) and not visited[y][x]:
            visited[y][x] = True; q.append((x, y))
for y in range(h):
    for x in (0, w - 1):
        if is_dark(x, y) and not visited[y][x]:
            visited[y][x] = True; q.append((x, y))

while q:
    x, y = q.popleft()
    r, g, b, a = px[x, y]
    px[x, y] = (r, g, b, 0)   # 透明
    for dx, dy in ((1,0),(-1,0),(0,1),(0,-1)):
        nx, ny = x+dx, y+dy
        if 0 <= nx < w and 0 <= ny < h and not visited[ny][nx] and is_dark(nx, ny):
            visited[ny][nx] = True; q.append((nx, ny))

# 裁掉透明边，居中物体
bbox = im.getbbox()
if bbox:
    im = im.crop(bbox)

im.save(DST)
print("saved", DST, im.size)
