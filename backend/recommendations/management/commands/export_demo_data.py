"""GitHub Pages 데모(서버 없는 정적 버전)에서 쓸 데이터를 JSON으로 내보낸다.

    python manage.py export_demo_data

산·태그·탐방로·재난위험지구·사고 예측은 실제 백엔드 데이터/모델 결과이고,
날씨(EXAMPLE_WEATHER)만 월별로 정해 둔 예시값이다.
"""
import json
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand

from recommendations import accident_model
from recommendations.loaders import (
    load_disaster_risk_zones,
    load_public_trail_courses,
    normalize_search_text,
)
from recommendations.mountain_recommend import _haversine, _weather_score
from recommendations.views import COURSE_SUMMARY_FIELDS, _get_mountains

# 월: (기온, 풍속, 습도, 산불위험) — 관측값이 아닌 데모용 예시
EXAMPLE_WEATHER = {
    1: (-2, 2.8, 48, "medium"), 2: (1, 2.9, 47, "medium"), 3: (7, 3.0, 50, "high"),
    4: (13, 2.9, 52, "high"), 5: (18, 2.6, 58, "medium"), 6: (23, 2.3, 66, "low"),
    7: (26, 2.2, 78, "low"), 8: (27, 2.2, 75, "low"), 9: (22, 2.1, 68, "low"),
    10: (15, 2.1, 62, "medium"), 11: (7, 2.4, 58, "medium"), 12: (1, 2.6, 52, "medium"),
}
COURSES_PER_MOUNTAIN = 12
ZONES_PER_MOUNTAIN = 30
ZONE_FIELDS = ("id", "district", "location", "facility", "risk_factor", "lat", "lng")
DEMO_DIR = Path(settings.BASE_DIR).parent / "frontend" / "src" / "demo" / "data"


def example_weather(month):
    temp, wind, humidity, wildfire = EXAMPLE_WEATHER[month]
    return {
        "temperature_c": temp, "wind_speed_ms": wind, "humidity_pct": humidity,
        "rainfall_mm": 0, "wildfire_risk": wildfire,
        "pm10_ugm3": 28, "pm25_ugm3": 14, "grade_pm10": "좋음", "grade_pm25": "좋음",
    }


def export_courses(mountains):
    """화면(GuideTab)과 같은 규칙으로, 목록에 있는 산의 탐방로만 고른다."""
    prepared = [
        (normalize_search_text(c.get("mountain", "")), normalize_search_text(c.get("name", "")), c)
        for c in load_public_trail_courses()
    ]
    picked = {}
    for m in mountains:
        needle = normalize_search_text(m["name"])
        matched = [
            c for mountain, name, c in prepared
            if (needle in mountain or needle in name)
            and (not c.get("lat") or _haversine(m["lat"], m["lng"], c["lat"], c["lng"]) <= 18)
        ]
        # 이름이 구체적인 코스를 앞에 둔다
        matched.sort(key=lambda c: normalize_search_text(c["name"]) == "주등산로")
        for c in matched[:COURSES_PER_MOUNTAIN]:
            picked[c["id"]] = {f: c[f] for f in COURSE_SUMMARY_FIELDS if f in c}
    return list(picked.values())


def export_zones(mountains):
    zones = load_disaster_risk_zones()
    result = {}
    for m in mountains:
        needle = normalize_search_text(m["name"])
        matched = [z for z in zones if needle in z.get("search_text", "")][:ZONES_PER_MOUNTAIN]
        if matched:
            result[m["name"]] = [{f: z[f] for f in ZONE_FIELDS if f in z} for z in matched]
    return result


def export_risk():
    """[월][요일(월=0)][시] → 위험 지수 / 주요 사고 유형. ml_risk_view와 같은 날씨 보정을 쓴다."""
    training = accident_model.get_accident_model_training_summary()
    if not training.get("trained"):
        raise RuntimeError("사고 예측 모델을 불러오지 못했습니다.")
    types = list(accident_model._type_clf.classes_)
    index, top = {}, {}
    for month in range(1, 13):
        w = example_weather(month)
        args = (w["temperature_c"], w["rainfall_mm"], w["wind_speed_ms"], w["humidity_pct"])
        penalty = (1.0 - _weather_score(w)) * 0.50
        index[month], top[month] = [], []
        for weekday in range(7):
            hourly = accident_model.predict_hourly_risk_indexes(month, weekday, *args)
            index[month].append([round(min(1.0, v + penalty), 3) for v in hourly])
            rows = [accident_model._feature_row(month, h, weekday, *args) for h in range(24)]
            proba = accident_model._type_clf.predict_proba(rows)
            top[month].append([int(row.argmax()) for row in proba])
    return {
        "types": types, "index": index, "top": top,
        "training": {k: training.get(k) for k in ("trained", "rows", "year_range")},
    }


def export_community():
    path = Path(settings.BASE_DIR) / "recommendations" / "fixtures" / "sample_community.json"
    rows = json.loads(path.read_text(encoding="utf-8"))
    names, posts, comments = {}, [], []
    for row in rows:
        f = row["fields"]
        if row["model"] == "auth.user":
            names[row["pk"]] = f["first_name"]
        elif row["model"] == "recommendations.post":
            posts.append({
                "id": row["pk"], "author_id": f["author"], "author": names[f["author"]],
                **{k: f[k] for k in ("title", "content", "category", "mountain", "course_name",
                                     "view_count", "created_at", "updated_at")},
            })
        elif row["model"] == "recommendations.comment":
            comments.append({
                "id": row["pk"], "post_id": f["post"], "author_id": f["author"],
                "author": names[f["author"]], "content": f["content"], "created_at": f["created_at"],
            })
    return {"posts": posts, "comments": comments}


class Command(BaseCommand):
    help = "GitHub Pages 데모용 정적 JSON을 frontend/src/demo/data에 만든다."

    def add_arguments(self, parser):
        parser.add_argument("--out", default=str(DEMO_DIR))

    def handle(self, *args, **options):
        out = Path(options["out"])
        out.mkdir(parents=True, exist_ok=True)
        mountains = _get_mountains()
        files = {
            "mountains": mountains,
            "courses": export_courses(mountains),
            "disasterZones": export_zones(mountains),
            "accidentRisk": export_risk(),
            "community": export_community(),
            "weather": {m: example_weather(m) for m in EXAMPLE_WEATHER},
        }
        for name, data in files.items():
            path = out / f"{name}.json"
            path.write_text(
                json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8",
            )
            self.stdout.write(f"{path.name}: {len(data)}건, {path.stat().st_size // 1024}KB")
