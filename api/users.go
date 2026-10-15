package api

import (
	"context"
	"database/sql"
	"errors"
	"log"
	"net/http"
	"regexp"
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
	Principal: func(u User) any {
		return Me{UserID: u.ID, Username: u.Username, DisplayName: u.DisplayName}
	},
	MaxAge: 14 * 24 * time.Hour,
}

type SignUp struct {
	borgo.Credentials
	Email       string `json:"email"`
	DisplayName string `json:"displayName"`
}

// asked by borgo.Signup before the password is hashed, so a refused form
// costs no PBKDF2; each refusal names the field the form points at
func (f SignUp) Validate() error {
	email := strings.ToLower(strings.TrimSpace(f.Email))
	username := strings.ToLower(strings.TrimSpace(f.Username))
	display := strings.TrimSpace(f.DisplayName)
	switch {
	case !emailRe.MatchString(email):
		return borgo.Refuse(http.StatusBadRequest, ErrorBody{Error: "that does not look like an email address", Field: "email"})
	case !usernameRe.MatchString(username):
		return borgo.Refuse(http.StatusBadRequest, ErrorBody{Error: "2-31 characters: lowercase letters, digits, dot, dash, underscore", Field: "username"})
	case display == "" || len(display) > 60:
		return borgo.Refuse(http.StatusBadRequest, ErrorBody{Error: "a display name is required, up to 60 characters", Field: "displayName"})
	case len(f.Password) < 10:
		return borgo.Refuse(http.StatusBadRequest, ErrorBody{Error: "at least 10 characters", Field: "password"})
	}
	return nil
}

type ErrorBody struct {
	Error string `json:"error"`
	Field string `json:"field,omitempty"`
}

var (
	emailRe    = regexp.MustCompile(`^[^@\s]+@[^@\s.]+\.[^@\s]+$`)
	usernameRe = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{1,30}$`)
)

// borgo.Signup over the app's own form: the session, the 201, the shed
// under a flood of hashes are borgo's; what is the app's is the store
func register(ctx context.Context, in SignUp, hash string) (User, error) {
	var user User
	err := db.DB.QueryRowContext(ctx,
		`insert into users (email, username, display_name, hash) values ($1, $2, $3, $4)
		 returning id, email, username, display_name`,
		strings.ToLower(strings.TrimSpace(in.Email)), strings.ToLower(strings.TrimSpace(in.Username)), strings.TrimSpace(in.DisplayName), hash,
	).Scan(&user.ID, &user.Email, &user.Username, &user.DisplayName)
	switch {
	case isUnique(err, "users_email_key"):
		return User{}, borgo.Refuse(http.StatusConflict, ErrorBody{Error: "that email is already registered", Field: "email"})
	case isUnique(err, "users_username_key"):
		return User{}, borgo.Refuse(http.StatusConflict, ErrorBody{Error: "that username is taken", Field: "username"})
	case err != nil:
		return User{}, err
	}
	// the about page counts these: the copy everyone shares stops being
	// true the moment this row lands
	if err := borgo.RevalidateTag("stats"); err != nil {
		log.Printf("revalidate stats: %v", err)
	}
	return user, nil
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
	borgo.Handle("POST /api/signup", borgo.Signup(&auth, register))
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
