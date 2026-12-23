#!/usr/bin/env python3
"""
Standalone Public AMC Live iNAV Recorder.
Collects live iNAV + previous EOD NAV + source timestamps across ALL ETFs
from verified zero-auth public AMC JSON endpoints:
  1. Mirae Asset  (https://etf.miraeasset.co.in/api/ticker)        - ~41 ETFs
  2. Zerodha MF   (https://api.zerodhafundhouse.com/api/v1/schemes)- ~10 ETFs
  3. Angel One MF (https://cms.angelonemf.com/api/inav-details)    - ~6 ETFs
  4. ^NSEI        (Yahoo Finance Nifty 50 Index live + prevClose)  - 1 benchmark

Outputs:
  - inav/data/amc_inav_YYYY-MM-DD.csv  (append-only time series for backtesting)
  - inav/data/latest.json              (latest snapshot for the iNAV web app)
  - inav/data/index.json               (summary of all recorded daily CSV files)
"""

import csv
import datetime
import json
import os
import ssl
import urllib.request

IST = datetime.timezone(datetime.timedelta(hours=5, minutes=30))
ROOT = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(ROOT, "inav", "data")
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"

ANGEL_SYMBOL_MAP = {
    "TotalMarketETF": "AONETOTAL",
    "TMQMETF": "AONETMMQ50",
    "SilverETF": "AONESILVER",
    "NiftyETF": "AONENIFTY",
    "Liquid ETF": "AONELIQUID",
    "GoldETF": "AONEGOLD",
}

CSV_FIELDS = [
    "recorded_at_ist",
    "amc",
    "symbol",
    "name",
    "category",
    "inav",
    "prev_nav",
    "prev_nav_date",
    "chg_pct",
    "source_ts",
]


def _get_json(url, timeout=15):
    ctx = ssl.create_default_context()
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _to_float(val):
    try:
        if val is None or val == "" or val == "-":
            return 0.0
        return float(str(val).replace(",", "").strip())
    except Exception:
        return 0.0


def _categorize(symbol, name):
    s = (symbol or "").upper()
    n = (name or "").upper()
    both = f"{s} {n}"
    if "LIQUID" in both or "1D RATE" in both or "OVERNIGHT" in both:
        return "Liquid"
    if "SILVER" in both:
        return "Silver"
    if "GOLD" in both:
        return "Gold"
    if "NIFTY 50" in n or "NIFTY50" in s or s in ("NIFTYETF", "NIFTYCASE", "AONENIFTY"):
        if "500" not in both and "NEXT" not in both and "VALUE" not in both and "EQUAL" not in both and "QUALITY" not in both and "TOTAL" not in both:
            return "Nifty 50"
    if any(k in both for k in ("GSEC", "G-SEC", "GILT", "BOND", "SDL", "HYBRID")):
        return "Debt"
    if any(k in both for k in ("FANG", "HANG SENG", "HKTECH", "S&P 500", "MASPTOP", "NASDAQ", "GLOBAL")):
        return "International"
    return "Equity/Other"


def fetch_mirae(now_ist):
    rows = []
    data = _get_json("https://etf.miraeasset.co.in/api/ticker")
    arr = data if isinstance(data, list) else data.get("data", data.get("tickerData", []))
    for o in arr:
        sym = str(o.get("NSE_Symbol") or "").strip().upper()
        name = str(o.get("ETF") or "").strip()
        inav = _to_float(o.get("INAV"))
        nav = _to_float(o.get("NAV"))
        if not sym or inav <= 0:
            continue
        chg = ((inav - nav) / nav * 100.0) if nav > 0 else _to_float(o.get("Per_Change_of_INAV"))
        rows.append({
            "recorded_at_ist": now_ist,
            "amc": "Mirae",
            "symbol": sym,
            "name": name,
            "category": _categorize(sym, name),
            "inav": round(inav, 6),
            "prev_nav": round(nav, 6),
            "prev_nav_date": "",
            "chg_pct": round(chg, 4),
            "source_ts": str(o.get("timestamp") or "").strip(),
        })
    return rows


def fetch_zerodha(now_ist):
    rows = []
    data = _get_json("https://api.zerodhafundhouse.com/api/v1/schemes")
    for s in data.get("data", []):
        st = s.get("schemeStats") or {}
        inav_obj = st.get("inav")
        if not isinstance(inav_obj, dict):
            continue
        inav = _to_float(inav_obj.get("val"))
        if inav <= 0:
            continue
        sym = str(s.get("ticker") or s.get("schemeCode") or "").strip().upper()
        name = str(s.get("name") or "").strip()
        nav = _to_float(st.get("nav"))
        nav_date = str(st.get("navDate") or "")[:10]
        chg = ((inav - nav) / nav * 100.0) if nav > 0 else 0.0
        rows.append({
            "recorded_at_ist": now_ist,
            "amc": "Zerodha",
            "symbol": sym,
            "name": name,
            "category": _categorize(sym, name),
            "inav": round(inav, 6),
            "prev_nav": round(nav, 6),
            "prev_nav_date": nav_date,
            "chg_pct": round(chg, 4),
            "source_ts": str(inav_obj.get("ts") or "").strip(),
        })
    return rows


def fetch_angelone(now_ist):
    rows = []
    data = _get_json("https://cms.angelonemf.com/api/inav-details")
    for o in data.get("content", []):
        raw_code = str(o.get("scheme_code") or "").strip()
        sym = ANGEL_SYMBOL_MAP.get(raw_code, raw_code.upper().replace(" ", ""))
        name = str(o.get("scheme_name") or "").strip()
        inav = _to_float(o.get("current_inav"))
        nav = _to_float(o.get("previous_day_nav"))
        if not sym or inav <= 0:
            continue
        chg = ((inav - nav) / nav * 100.0) if nav > 0 else (_to_float(o.get("percentage_change")) * 100.0)
        rows.append({
            "recorded_at_ist": now_ist,
            "amc": "AngelOne",
            "symbol": sym,
            "name": name,
            "category": _categorize(sym, name),
            "inav": round(inav, 6),
            "prev_nav": round(nav, 6),
            "prev_nav_date": "",
            "chg_pct": round(chg, 4),
            "source_ts": "",
        })
    return rows


def fetch_nsei(now_ist):
    last_err = None
    data = None
    for host in ("query1.finance.yahoo.com", "query2.finance.yahoo.com"):
        try:
            data = _get_json(f"https://{host}/v8/finance/chart/%5ENSEI?range=5d&interval=1d")
            break
        except Exception as e:
            last_err = e
    if data is None:
        raise last_err
    res = data["chart"]["result"][0]
    meta = res.get("meta") or {}
    ltp = _to_float(meta.get("regularMarketPrice"))
    prev = _to_float(meta.get("chartPreviousClose") or meta.get("previousClose"))
    # Prefer the prior daily bar close if available
    ts_list = res.get("timestamp") or []
    closes = (res.get("indicators", {}).get("quote") or [{}])[0].get("close") or []
    valid_bars = []
    for t, c in zip(ts_list, closes):
        if c is not None:
            d = datetime.datetime.fromtimestamp(t, IST).strftime("%Y-%m-%d")
            valid_bars.append((d, float(c)))
    today_str = now_ist[:10]
    prev_date = ""
    for d, c in reversed(valid_bars):
        if d < today_str:
            prev = c
            prev_date = d
            break
    if ltp <= 0:
        return []
    chg = ((ltp - prev) / prev * 100.0) if prev > 0 else 0.0
    mkt_ts = meta.get("regularMarketTime")
    src_ts = datetime.datetime.fromtimestamp(mkt_ts, IST).isoformat() if mkt_ts else ""
    return [{
        "recorded_at_ist": now_ist,
        "amc": "Index",
        "symbol": "^NSEI",
        "name": "NIFTY 50 Index",
        "category": "Nifty 50",
        "inav": round(ltp, 4),
        "prev_nav": round(prev, 4),
        "prev_nav_date": prev_date,
        "chg_pct": round(chg, 4),
        "source_ts": src_ts,
    }]


def main():
    os.makedirs(DATA_DIR, exist_ok=True)
    now = datetime.datetime.now(IST)
    now_ist = now.strftime("%Y-%m-%d %H:%M:%S")
    date_str = now.strftime("%Y-%m-%d")

    all_rows = []
    errors = {}
    counts = {}

    for label, fn in [
        ("Mirae", fetch_mirae),
        ("Zerodha", fetch_zerodha),
        ("AngelOne", fetch_angelone),
        ("Index", fetch_nsei),
    ]:
        try:
            r = fn(now_ist)
            counts[label] = len(r)
            all_rows.extend(r)
            print(f"[OK] {label}: {len(r)} rows")
        except Exception as e:
            counts[label] = 0
            errors[label] = str(e)
            print(f"[ERR] {label}: {e}")

    # Keep only Gold, Silver, and Nifty 50 (9 AMC ETFs + ^NSEI)
    all_rows = [r for r in all_rows if r.get("category") in ("Gold", "Silver", "Nifty 50")]

    if not all_rows:
        print("No rows fetched; skipping write.")
        return

    # 1. Append to daily CSV
    csv_path = os.path.join(DATA_DIR, f"amc_inav_{date_str}.csv")
    write_header = not os.path.exists(csv_path)
    with open(csv_path, "a", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=CSV_FIELDS)
        if write_header:
            writer.writeheader()
        writer.writerows(all_rows)

    # 2. Write latest.json snapshot (consumed directly by the iNAV web app)
    latest = {
        "recorded_at_ist": now_ist,
        "total_rows": len(all_rows),
        "counts": counts,
        "errors": errors,
        "rows": all_rows,
    }
    with open(os.path.join(DATA_DIR, "latest.json"), "w", encoding="utf-8") as f:
        json.dump(latest, f, ensure_ascii=False, indent=2)

    # 3. Rebuild index.json listing available daily CSV files
    files = []
    for fn in sorted(os.listdir(DATA_DIR)):
        if fn.startswith("amc_inav_") and fn.endswith(".csv"):
            fp = os.path.join(DATA_DIR, fn)
            with open(fp, "r", encoding="utf-8") as rf:
                row_count = max(0, sum(1 for _ in rf) - 1)
            files.append({"file": fn, "date": fn[9:-4], "rows": row_count})
    with open(os.path.join(DATA_DIR, "index.json"), "w", encoding="utf-8") as f:
        json.dump({"updated_at_ist": now_ist, "files": files}, f, ensure_ascii=False, indent=2)

    print(f"Saved {len(all_rows)} rows -> {csv_path}")


if __name__ == "__main__":
    main()
