from datetime import datetime

from ninja import Schema


class AnnouncementIn(Schema):
    title: str
    body: str
    team_id: int | None = None
    publish_at: datetime | None = None


class AnnouncementOut(Schema):
    id: int
    title: str
    body: str
    team_name: str | None
    author_email: str
    publish_at: datetime | None
    created_at: datetime
    is_read: bool = False

    @staticmethod
    def resolve_team_name(obj):
        return obj.team.name if obj.team_id else None

    @staticmethod
    def resolve_author_email(obj):
        return obj.author.email
