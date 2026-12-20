#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
更新 美联储鹰鸽指数 数据文件 data/fed_hawk_dove.json（宏观日报「美联储鹰鸽指数」板块数据源）。

金十数据 mp-api 的 fed-index 接口需要登录态（PLUS 会员），GitHub Actions 上没有凭据，
因此走本机 Kimi WebBridge（127.0.0.1:10086）用用户浏览器里的金十登录态抓取。
前提：浏览器开着且 WebBridge 扩展已连接、用户已登录金十（PLUS）。

用法： python scripts/update_fed_hawk_dove.py
"""
import json
import os
import sys
import time
import urllib.request

BRIDGE = "http://127.0.0.1:10086/command"
SESSION = "fed-hawk-dove"
PAGE = ("https://www.jin10.com/minipro/index.html#/pages_plus/fedHawkDove/"
        "fedHawkDove?type=4&id=550199&category=fed_hawk_dove")
HEADERS = {"x-app-id": "fiXF2nOnDycGutVA", "x-version": "1.0"}
ROLE_CN = {"chair": "主席", "vice_chair": "副主席", "governor": "理事",
           "ny_president": "纽约联储主席", "president": "地区联储主席"}


def bridge(action, args):
    body = json.dumps({"action": action, "args": args, "session": SESSION}).encode("utf-8")
    req = urllib.request.Request(BRIDGE, data=body, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode("utf-8"))


def evaluate(code):
    res = bridge("evaluate", {"code": code})
    if not res.get("ok"):
        raise RuntimeError("evaluate 失败: %s" % res)
    return res["data"]["value"]


FETCH_JS = r"""
(async()=>{
  const h={"x-app-id":"fiXF2nOnDycGutVA","x-version":"1.0"};
  const ov=await fetch('https://mp-api.jin10.com/api/fed-index/overview',{headers:h,credentials:'include'}).then(r=>r.json());
  if(ov.status!==200) return JSON.stringify({error:'overview '+ov.status+' '+ov.message});
  const hs=await fetch('https://mp-api.jin10.com/api/fed-index/history?days=90',{headers:h,credentials:'include'}).then(r=>r.json());
  const ids=ov.data.roster.members.map(m=>m.id);
  const members=[];
  await Promise.all(ids.map(async id=>{
    try{
      const m=await fetch('https://mp-api.jin10.com/api/fed-index/member?id='+id,{headers:h,credentials:'include'}).then(r=>r.json());
      const c=m.data.member.current, r=m.data.member;
      members.push({id:id,name:r.name,role:c.role,voter:c.voter,score:c.score,label:c.label,latest:c.latest_event_date});
    }catch(e){}
  }));
  return JSON.stringify({overview:ov.data, history:hs.data.data, members:members});
})()
"""


def main():
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out_path = os.path.join(root, "data", "fed_hawk_dove.json")

    # 打开页面（利用浏览器登录态），再直接调接口
    try:
        bridge("navigate", {"url": PAGE, "newTab": True, "group_title": "鹰鸽指数更新"})
    except Exception as e:
        print("navigate 失败（若 daemon 未启动请先运行 kimi-webbridge start）: %s" % e)
        sys.exit(1)
    time.sleep(4)
    raw = evaluate(FETCH_JS)
    payload = json.loads(raw)
    if "error" in payload:
        print("抓取失败:", payload["error"])
        print("请确认浏览器里已登录金十（PLUS 会员），然后重试。")
        sys.exit(1)

    ov, hist, members = payload["overview"], payload["history"], payload["members"]
    cur = ov["current"]
    series = [[h["date"], h["score_display"]] for h in hist]
    score = cur["score_display"]
    d1 = score - series[-2][1] if len(series) > 1 else None
    d7 = score - series[-8][1] if len(series) > 7 else None
    cme0 = (ov.get("cme", {}).get("meetings") or [{}])[0]
    cats = {c["key"]: c["probability_percent"] for c in cme0.get("categories", [])}
    probs = cme0.get("probabilities", [])
    lead = max(probs, key=lambda p: p["probability_percent"]) if probs else None
    dec = ov.get("decision", {})
    tgt = "%d–%.2f%%" % (dec.get("lower_bps", 0) / 100, dec.get("upper_bps", 0) / 100) if dec else None

    data = {
        "updated": cur["date"],
        "source": "金十数据 · 美联储鹰鸽指数",
        "url": "https://www.jin10.com/minipro/index.html#/pages_plus/fedHawkDove/fedHawkDove",
        "current": {"date": cur["date"], "score": score, "label": cur["label"], "d1": d1, "d7": d7},
        "cme": {
            "meeting": cme0.get("meeting", {}).get("meeting_date"),
            "current_target": tgt,
            "cut": cats.get("cut"), "hold": cats.get("hold"), "hike": cats.get("hike"),
            "lead_target": ("%d–%.2f%%" % (lead["lower_bps"] / 100, lead["upper_bps"] / 100)) if lead else None,
            "lead_prob": lead["probability_percent"] if lead else None,
        },
        "members": [{"name": m["name"], "role": ROLE_CN.get(m["role"], m["role"]),
                     "voter": m["voter"], "score": m["score"], "label": m["label"],
                     "latest": m["latest"]} for m in members],
        "history": series,
    }
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    print("OK %s  score=%s (%s) d1=%s d7=%s -> %s" % (cur["date"], score, cur["label"], d1, d7, out_path))


if __name__ == "__main__":
    main()
