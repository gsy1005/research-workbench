#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成 SOFR 年末季节性图 charts/sofr_seasonal.png（SOFR-IORB 利差 12月逐日多年对比 + 当年全年日度）

数据源: data/chart_series.js (SOFR) + FRED IORB 历史（本机 fredgraph 被墙时走 igo_open_data 网关）。
用法: python scripts/gen_sofr_seasonal.py
"""
import json, csv, os, subprocess, sys, datetime, calendar

import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import matplotlib.dates as mdates
from matplotlib import font_manager

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GW_TOOL = os.environ.get('IGO_TOOL', r'D:/KimiData/daimon-share/daimon/runtime/kimi-code/home/plugins/managed/igo_open_data/scripts/igo_open_data_tool.py')
IORB_CACHE = os.path.join(BASE, 'data', 'fred_IORB_hist.csv')

for f in font_manager.findSystemFonts():
    if any(k in f.lower() for k in ['msyh', 'simhei', 'simkai', 'kaiti']):
        try: font_manager.fontManager.addfont(f)
        except Exception: pass
plt.rcParams['font.family'] = ['Microsoft YaHei', 'SimHei', 'KaiTi', 'sans-serif']
plt.rcParams['axes.unicode_minus'] = False


def load_series():
    raw = open(os.path.join(BASE, 'data', 'chart_series.js'), encoding='utf-8').read()
    CS = json.loads(raw[raw.index('{'):].rstrip(';\n'))
    return dict(CS.get('SOFR', [])), CS.get('IORB', [])


def load_iorb_hist():
    """IORB 2021-07 至今；优先本地缓存（>30天新鲜），否则经 igo_open_data 网关拉取。"""
    need = True
    if os.path.exists(IORB_CACHE):
        mtime = datetime.datetime.fromtimestamp(os.path.getmtime(IORB_CACHE))
        need = (datetime.datetime.now() - mtime).days > 30
    if need:
        if not os.path.exists(GW_TOOL):
            print('缺少 IORB 缓存且网关工具不可用:', GW_TOOL)
            sys.exit(1)
        tmp = IORB_CACHE + '.tmp'
        r = subprocess.run(['python', GW_TOOL, 'call', '--data-source', 'fred', '--api-name', 'fred_query',
                            '--params-json', json.dumps({'id': 'IORB', 'start': '2021-07-01',
                                                         'filepath': tmp, 'limit': 5000})],
                           capture_output=True, text=True, timeout=300)
        if not os.path.exists(tmp):
            print('IORB 网关拉取失败', (r.stdout or r.stderr)[-200:]); sys.exit(1)
        os.replace(tmp, IORB_CACHE)
    iorb = {}
    for row in csv.DictReader(open(IORB_CACHE, encoding='utf-8')):
        v = (row.get('value') or '').strip()
        if v and v != '.':
            iorb[row['date']] = float(v)
    return iorb


def main():
    sofr, _ = load_series()
    iorb = load_iorb_hist()
    spread = {d: round((v - iorb[d]) * 100, 1) for d, v in sofr.items() if d in iorb}

    dec = {}
    for d, s in spread.items():
        if int(d[5:7]) == 12:
            dec.setdefault(int(d[:4]), {})[int(d[8:10])] = s
    cur_d = max(spread); cur = spread[cur_d]

    fig, (ax1, ax2) = plt.subplots(2, 1, figsize=(13, 8.8), gridspec_kw={'height_ratios': [1.3, 1]})
    colors = {2021: '#b9c4d4', 2022: '#93a7c0', 2023: '#6b87a8', 2024: '#486890', 2025: '#2f5178', 2026: '#d63a2b'}
    cmap = [plt.cm.Blues, None]

    for y in sorted(dec):
        xs = sorted(dec[y]); ys = [dec[y][d] for d in xs]
        lw = 3.4 if y == 2026 else 1.5; z = 10 if y == 2026 else 2
        ax1.plot(xs, ys, color=colors.get(y, '#999'), lw=lw, zorder=z, label=str(y),
                 marker='o' if y == 2026 else None, ms=4.5 if y == 2026 else 0)
    ax1.axhline(0, color='#999', lw=.8, ls='--')
    ax1.set_xticks([1, 5, 10, 15, 20, 25, 31]); ax1.set_xlim(0.5, 31.5)
    ax1.set_xlabel('12月 · 日', fontsize=11); ax1.set_ylabel('bp')
    ax1.set_title('SOFR − IORB 利差 · 12月逐日（年末资金面季节性，bp）', fontsize=15, fontweight='bold', loc='left')
    ax1.legend(ncol=6, fontsize=10, frameon=False, loc='upper left')
    ax1.grid(alpha=.25)
    ax1.annotate('%s  %+.0f bp' % (cur_d, cur), xy=(int(cur_d[8:10]), cur), xytext=(-215, 26),
                 textcoords='offset points', fontsize=11.5, fontweight='bold', color='#d63a2b',
                 arrowprops=dict(arrowstyle='->', color='#d63a2b'))
    for y in sorted(dec):
        lastd = max(dec[y]); s = dec[y][lastd]
        ax1.annotate('%+d' % s, xy=(lastd, s), xytext=(4, -2), textcoords='offset points',
                     fontsize=9, color=colors.get(y, '#999'))

    yr = int(cur_d[:4])
    d_y = sorted(d for d in spread if d.startswith(str(yr)))
    xs = [datetime.datetime.strptime(d, '%Y-%m-%d') for d in d_y]
    ys = [spread[d] for d in d_y]
    ax2.plot(xs, ys, color='#d63a2b', lw=1.6)
    ax2.axhline(0, color='#999', lw=.8, ls='--')
    for m in range(1, 13):
        last = calendar.monthrange(yr, m)[1]
        while ('%d-%02d-%02d' % (yr, m, last)) not in spread and last > 25:
            last -= 1
        ax2.axvline(datetime.datetime(yr, m, last), color='#c9d4e4', lw=1, zorder=0)
    ax2.set_title('%d年 全年日度利差（浅竖线=月末最后交易日）' % yr, fontsize=12, loc='left')
    ax2.set_ylabel('bp'); ax2.set_xlim(xs[0], xs[-1])
    ax2.xaxis.set_major_formatter(mdates.DateFormatter('%m月'))
    ax2.grid(alpha=.25)
    fig.text(0.99, 0.005, '数据: FRED (SOFR / IORB)，截至 %s · 仅供研究参考' % cur_d,
             ha='right', fontsize=9, color='#8a97ab')
    plt.tight_layout()
    out = os.path.join(BASE, 'charts', 'sofr_seasonal.png')
    plt.savefig(out, dpi=150, bbox_inches='tight')
    print('OK ->', out, '| 最新', cur_d, '%+.1fbp' % cur)


if __name__ == '__main__':
    main()
