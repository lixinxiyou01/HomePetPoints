"""用 edge-tts 预生成题目语音（四类题型），输出 public/audio/quiz/*.mp3

用法：
    python tools/gen-quiz-tts.py            # 全量生成（已存在的跳过）
    python tools/gen-quiz-tts.py --limit 5  # 只生成前 5 条，用来试听/试算体积

依赖：pip install edge-tts imageio-ffmpeg
音频统一重编码成 16kHz 单声道 16kbps，语音清晰、体积约为原始 1/3。
"""
import asyncio
import json
import os
import subprocess
import sys
import tempfile

import edge_tts
import imageio_ffmpeg

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIST = os.path.join(ROOT, '_stagegen', 'quiz-tts.json')
OUT = os.path.join(ROOT, 'public', 'audio', 'quiz')
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()

VOICE = {'zh': 'zh-CN-XiaoxiaoNeural', 'en': 'en-US-JennyNeural'}
RATE = {'zh': '+8%', 'en': '+0%'}
CONCURRENCY = 6


def compress(src, dst):
    subprocess.run(
        [FFMPEG, '-y', '-loglevel', 'error', '-i', src,
         '-ac', '1', '-ar', '16000', '-b:a', '16k', dst],
        check=True,
    )


async def one(item, sem, stats):
    dst = os.path.join(OUT, item['file'])
    if os.path.exists(dst) and os.path.getsize(dst) > 0:
        stats['skip'] += 1
        return
    async with sem:
        for attempt in range(3):
            tmp = None
            try:
                fd, tmp = tempfile.mkstemp(suffix='.mp3')
                os.close(fd)
                com = edge_tts.Communicate(item['text'], VOICE[item['lang']], rate=RATE[item['lang']])
                await com.save(tmp)
                await asyncio.to_thread(compress, tmp, dst)
                stats['ok'] += 1
                return
            except Exception as e:  # noqa: BLE001
                if attempt == 2:
                    stats['fail'] += 1
                    stats['errors'].append((item['text'][:20], str(e)[:80]))
                else:
                    await asyncio.sleep(0.8 * (attempt + 1))
            finally:
                if tmp and os.path.exists(tmp):
                    try:
                        os.remove(tmp)
                    except OSError:
                        pass


async def main():
    limit = 0
    if '--limit' in sys.argv:
        limit = int(sys.argv[sys.argv.index('--limit') + 1])
    with open(LIST, encoding='utf-8') as f:
        items = json.load(f)
    if limit:
        items = items[:limit]
    os.makedirs(OUT, exist_ok=True)
    stats = {'ok': 0, 'skip': 0, 'fail': 0, 'errors': []}
    sem = asyncio.Semaphore(CONCURRENCY)
    tasks = [asyncio.create_task(one(it, sem, stats)) for it in items]
    done = 0
    for t in asyncio.as_completed(tasks):
        await t
        done += 1
        if done % 100 == 0 or done == len(tasks):
            print(f'  进度 {done}/{len(tasks)}  新增 {stats["ok"]}  跳过 {stats["skip"]}  失败 {stats["fail"]}', flush=True)

    total = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT) if f.endswith('.mp3'))
    print(f'\n完成：新增 {stats["ok"]}，跳过 {stats["skip"]}，失败 {stats["fail"]}')
    print(f'音频目录 {OUT}')
    print(f'文件数 {len([f for f in os.listdir(OUT) if f.endswith(".mp3")])}，总体积 {total / 1024 / 1024:.1f} MB')
    if stats['errors']:
        print('失败样例：', stats['errors'][:5])


if __name__ == '__main__':
    asyncio.run(main())
