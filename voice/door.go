package voice

// Door is what is known of somebody standing at a call: the room it is in,
// what they are in the workspace, and whether they were added to the room
// by name.
type Door struct {
	// "public", "private" or "dm"
	Kind string
	// "owner", "admin", "member" or "guest"
	Role string
	// a row in the room's members: what a private room, a conversation and a
	// guest anywhere need
	Inside bool
	// they walked out of this public room: they read it, and are not in it
	Left     bool
	Archived bool
	// a script speaking with a token has no microphone
	Script bool
}

// Admit says why somebody may not join a call, or "" when they may. It is
// asked after the room has already answered that this person may read it,
// with the same rule written a second time: a call is joined by whoever
// may read the room and is in it, and by nobody else. If the two ever
// disagree, the stricter one wins. Whoever left a public room reads it from
// outside and adds nothing to it, their voice included, until they are back.
func Admit(d Door) string {
	if d.Script {
		return "a call is for people: a token speaks in writing"
	}
	switch d.Role {
	case "owner", "admin", "member", "guest":
	default:
		return "you are not in this workspace"
	}
	reads := false
	switch d.Kind {
	case "public":
		reads = d.Role != "guest" || d.Inside
	case "private", "dm":
		reads = d.Inside
	}
	if !reads {
		return "this room is not open to you"
	}
	if d.Left {
		return "you left this room: join it again to take part in it"
	}
	if d.Archived {
		return "this room is archived: nothing more is said in it"
	}
	return ""
}
