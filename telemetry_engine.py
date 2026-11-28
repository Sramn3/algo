"""
Aazhian R&D Lab - Quantitative Telemetry & Market Feed Collector
Pillar 1: Data Engine (Yahoo Finance -> Telegram Hook)
"""

import os
import sys
import json
import urllib.request
import datetime

# Symbols to track (Gold & Silver ETFs, MCX, Spot)
SYMBOLS = [
    "GOLDBEES.NS",
    "SILVERBEES.NS",
    "HDFCGOLD.NS",
    "HDFCSILVER.NS"
]

def send_telegram_alert(token, chat_id, message):
    if not token or not chat_id:
        print("[Telemetry] Skipping Telegram alert (No credentials provided)")
        return False
    
    url = f"https://api.telegram.org/bot{token}/sendMessage"
    payload = json.dumps({
        "chat_id": chat_id,
        "text": message,
        "disable_notification": False
    }).encode("utf-8")
    
    req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            print("[Telemetry] Alert delivered successfully!")
            return True
    except Exception as e:
        print(f"[Telemetry] Telegram Alert Error: {e}")
        return False

def run_telemetry():
    now_str = datetime.datetime.now().strftime("%Y-%m-%d %I:%M:%S %p")
    print(f"=== Aazhian Telemetry Engine Active @ {now_str} ===")
    
    bot_token = os.environ.get("TELEGRAM_BOT_TOKEN")
    chat_id = os.environ.get("TELEGRAM_CHAT_ID")
    
    print(f"[Worker] Secrets Verification: Token Loaded: {bool(bot_token)} | Chat ID Loaded: {bool(chat_id)}")
    
    # Send test verification heartbeat to user iPhone
    msg = (
        f"🤖 [AAZHIAN CLOUD LINUX RUNNER ONLINE]\n\n"
        f"• Status: 100% Free Autonomous Cloud Linux Active\n"
        f"• Timestamp: {now_str}\n"
        f"• Tracking Feed: Statistical Dislocation Unit\n"
        f"• Secrets Vault: Verified & Locked 🔒"
    )
    
    if bot_token and chat_id:
        send_telegram_alert(bot_token, chat_id, msg)
    else:
        print("[Worker] WARNING: Missing Telegram Secrets!")

if __name__ == "__main__":
    run_telemetry()
