import pytest
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select

from app.db import init_db
from app.models import Job, JobStatus, Lecture, LectureStatus, MediaKind


def make_lecture(**overrides) -> Lecture:
    data = dict(
        title="Intro to Networks",
        original_filename="net.mp4",
        media_path="x/original.mp4",
        kind=MediaKind.video,
        duration_s=3600.0,
        size_bytes=1234,
    )
    data.update(overrides)
    return Lecture(**data)


@pytest.fixture
def engine(tmp_path):
    return init_db(tmp_path / "test.db")


def test_lecture_round_trip(engine):
    with Session(engine) as s:
        lec = make_lecture()
        s.add(lec)
        s.commit()
        lec_id = lec.id

    with Session(engine) as s:
        got = s.get(Lecture, lec_id)
        assert got is not None
        assert got.title == "Intro to Networks"
        assert got.kind is MediaKind.video
        assert got.status is LectureStatus.uploaded
        assert len(got.id) == 32
        assert got.created_at is not None


def test_job_belongs_to_lecture(engine):
    with Session(engine) as s:
        lec = make_lecture()
        s.add(lec)
        s.commit()
        s.add(Job(lecture_id=lec.id, stage="transcribe"))
        s.commit()
        jobs = s.exec(select(Job).where(Job.lecture_id == lec.id)).all()
        assert [j.stage for j in jobs] == ["transcribe"]
        assert jobs[0].status is JobStatus.pending


def test_job_requires_existing_lecture(engine):
    with Session(engine) as s:
        s.add(Job(lecture_id="does-not-exist", stage="probe"))
        with pytest.raises(IntegrityError):
            s.commit()


def test_deleting_lecture_cascades_to_jobs(engine):
    with Session(engine) as s:
        lec = make_lecture()
        s.add(lec)
        s.commit()
        s.add(Job(lecture_id=lec.id, stage="probe"))
        s.commit()
        s.delete(lec)
        s.commit()
        assert s.exec(select(Job)).all() == []


def test_new_columns_are_added_to_an_old_database(tmp_path):
    """A DB created before `language` existed gets the column on startup."""
    import sqlite3

    db = tmp_path / "old.db"
    con = sqlite3.connect(db)
    con.execute(
        "CREATE TABLE lecture (id VARCHAR PRIMARY KEY, title VARCHAR NOT NULL, original_filename VARCHAR NOT NULL,"
        " media_path VARCHAR NOT NULL, kind VARCHAR NOT NULL, duration_s FLOAT NOT NULL, size_bytes INTEGER NOT NULL,"
        " status VARCHAR NOT NULL, stage VARCHAR, error VARCHAR, created_at DATETIME NOT NULL)"
    )
    con.execute("INSERT INTO lecture VALUES ('a','Old','o.mp4','a/original.mp4','video',1,1,'uploaded',NULL,NULL,'2026-01-01')")
    con.commit()
    con.close()

    engine = init_db(db)
    with Session(engine) as s:
        old = s.get(Lecture, "a")
        assert old.title == "Old" and old.language is None
