package api

import (
	"context"
	"database/sql"
	"errors"
	"log"
	"net/http"
	"regexp"
	"runtime"
	"strings"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
)

type User struct {
	ID          int64
	Email       string
	Username    string
	DisplayName string
	Hash        string
}

// what the signed cookie carries. Deliberately NOT the role: roles are
// per-workspace and revocable, and a role in a cookie survives the demotion
// that revoked it (borgo has no session revocation). See FRICTION F3.
type Me struct {
	UserID      int64  `json:"userId"`
	Username    string `json:"username"`
	DisplayName string `json:"displayName"`
}

var auth = borgo.Auth[User]{
	Lookup: func(ctx context.Context, username string) (User, string, error) {
		var u User
		err := db.DB.QueryRowContext(ctx,
			`select id, email, username, display_name, hash from users where username = $1`,
			strings.ToLower(username),
		).Scan(&u.ID, &u.Email, &u.Username, &u.DisplayName, &u.Hash)
		if err != nil {
			return User{}, "", err
		}
		return u, u.Hash, nil
	},
	// Register is left nil: borgo's register handler decodes a fixed
	// {username, password} and this app needs an email and a display name.
	// signUp below is the replacement. See FRICTION F5.
	Principal: func(u User) any {
		return Me{UserID: u.ID, Username: u.Username, DisplayName: u.DisplayName}
	},
	MaxAge: 14 * 24 * time.Hour,
}

// borgo holds a bounded number of password hashes in flight so a flood of
// sign-ins cannot pin every core in PBKDF2 - and keeps that guard private, so
// a hand-written register (which every app with an email field needs) drops
// it. Reimplemented here, badly, because it must exist. See FRICTION F6.
var hashSlots = make(chan struct{}, max(4, runtime.GOMAXPROCS(0)))

func withHashSlot(w http.ResponseWriter, r *http.Request, work func()) bool {
	timer := time.NewTimer(5 * time.Second)
	defer timer.Stop()
	select {
	case hashSlots <- struct{}{}:
		defer func() { <-hashSlots }()
		work()
		return true
	case <-r.Context().Done():
		return false
	case <-timer.C:
		w.Header().Set("Retry-After", "1")
		borgo.JSON(w, http.StatusServiceUnavailable, ErrorBody{Error: "too many sign-ups in flight, retry"})
		return false
	}
}

type SignUp struct {
	Email       string `json:"email"`
	Username    string `json:"username"`
	DisplayName string `json:"displayName"`
	Password    string `json:"password"`
}

type ErrorBody struct {
	Error string `json:"error"`
	Field string `json:"field,omitempty"`
}

var (
	emailRe    = regexp.MustCompile(`^[^@\s]+@[^@\s.]+\.[^@\s]+$`)
	usernameRe = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{1,30}$`)
)

//borgo:route POST /api/signup
func signUp(w http.ResponseWriter, r *http.Request) {
	in, err := borgo.Bind[SignUp](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	in.Email = strings.ToLower(strings.TrimSpace(in.Email))
	in.Username = strings.ToLower(strings.TrimSpace(in.Username))
	in.DisplayName = strings.TrimSpace(in.DisplayName)

	switch {
	case !emailRe.MatchString(in.Email):
		borgo.JSON(w, http.StatusBadRequest, ErrorBody{Error: "that does not look like an email address", Field: "email"})
		return
	case !usernameRe.MatchString(in.Username):
		borgo.JSON(w, http.StatusBadRequest, ErrorBody{Error: "2-31 characters: lowercase letters, digits, dot, dash, underscore", Field: "username"})
		return
	case in.DisplayName == "" || len(in.DisplayName) > 60:
		borgo.JSON(w, http.StatusBadRequest, ErrorBody{Error: "a display name is required, up to 60 characters", Field: "displayName"})
		return
	case len(in.Password) < 10:
		borgo.JSON(w, http.StatusBadRequest, ErrorBody{Error: "at least 10 characters", Field: "password"})
		return
	}

	var hash string
	if !withHashSlot(w, r, func() {
		hash, err = borgo.DefaultHasher().Hash(in.Password)
	}) {
		return
	}
	if err != nil {
		borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "could not create the account"})
		return
	}

	var user User
	err = db.DB.QueryRowContext(r.Context(),
		`insert into users (email, username, display_name, hash) values ($1, $2, $3, $4)
		 returning id, email, username, display_name`,
		in.Email, in.Username, in.DisplayName, hash,
	).Scan(&user.ID, &user.Email, &user.Username, &user.DisplayName)
	if err != nil {
		if isUnique(err, "users_email_key") {
			borgo.JSON(w, http.StatusConflict, ErrorBody{Error: "that email is already registered", Field: "email"})
			return
		}
		if isUnique(err, "users_username_key") {
			borgo.JSON(w, http.StatusConflict, ErrorBody{Error: "that username is taken", Field: "username"})
			return
		}
		borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "could not create the account"})
		return
	}

	me := Me{UserID: user.ID, Username: user.Username, DisplayName: user.DisplayName}
	if err := borgo.SetSession(w, me, 14*24*time.Hour); err != nil {
		borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "account created, but the session could not be issued"})
		return
	}
	// the about page counts these: the copy everyone shares stops being
	// true the moment this row lands
	if err := borgo.RevalidateTag("stats"); err != nil {
		log.Printf("revalidate stats: %v", err)
	}
	borgo.JSON(w, http.StatusCreated, me)
}

//borgo:route GET /api/me
func currentUser(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		borgo.JSON(w, http.StatusUnauthorized, ErrorBody{Error: "unauthenticated"})
		return
	}
	borgo.JSON(w, http.StatusOK, me)
}

func init() {
	borgo.Handle("POST /api/login", auth.LoginHandler)
	borgo.Handle("POST /api/logout", auth.LogoutHandler)
}

func isUnique(err error, constraint string) bool {
	return err != nil && strings.Contains(err.Error(), constraint)
}

func userByID(ctx context.Context, id int64) (User, error) {
	var u User
	err := db.DB.QueryRowContext(ctx,
		`select id, email, username, display_name, hash from users where id = $1`, id,
	).Scan(&u.ID, &u.Email, &u.Username, &u.DisplayName, &u.Hash)
	if errors.Is(err, sql.ErrNoRows) {
		return User{}, errors.New("user not found")
	}
	return u, err
}
