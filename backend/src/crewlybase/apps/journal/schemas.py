from ninja import Schema


class UndoStateOut(Schema):
    """What the Undo/Redo buttons need: enabled state plus the action's name."""

    can_undo: bool
    undo_label: str | None
    can_redo: bool
    redo_label: str | None


class UndoResultOut(UndoStateOut):
    # The action that was just reversed / replayed, for the confirmation line.
    label: str
