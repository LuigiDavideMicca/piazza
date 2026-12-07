package storage

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

// S3 keeps the files in a bucket of a service that speaks Amazon S3's
// protocol: AWS itself, MinIO, Garage, Ceph, and the object storage most
// hosts sell. Five requests are all piazza makes of it - put, head, get
// (with a range), delete, and a look at the bucket at boot - so they are
// written here, signed with AWS Signature Version 4, rather than brought in
// with a client library and everything it depends on.
//
// The bucket stays private. Objects are written with no ACL, and read only
// by this server, which streams them to whoever the app let through: no
// address that works without the app is ever handed out.
type S3 struct {
	// scheme and host, with a port if it is not the scheme's own:
	// https://s3.eu-central-1.amazonaws.com, http://127.0.0.1:9000
	Endpoint *url.URL
	Bucket   string
	Region   string
	// written before every key: "piazza/" keeps piazza's files in a folder
	// of a bucket that holds other things
	Prefix    string
	AccessKey string
	SecretKey string
	// the bucket in the path (endpoint/bucket/key), as MinIO and most
	// services that are not AWS want, rather than in the host name
	// (bucket.endpoint/key)
	PathStyle bool
	// nil: a client of its own, with a deadline on everything but the body
	Client *http.Client
	// the clock requests are signed with; a test sets it
	now func() time.Time
}

var defaultClient = &http.Client{
	Transport: &http.Transport{
		Proxy:                 http.ProxyFromEnvironment,
		DialContext:           (&net.Dialer{Timeout: 10 * time.Second, KeepAlive: 30 * time.Second}).DialContext,
		TLSHandshakeTimeout:   10 * time.Second,
		ResponseHeaderTimeout: 30 * time.Second,
		MaxIdleConnsPerHost:   16,
		IdleConnTimeout:       90 * time.Second,
	},
	// a bucket that redirects is misconfigured: the signature would not
	// hold at the other end anyway, and following it could carry a request
	// somewhere it was not meant to go
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

func (s *S3) client() *http.Client {
	if s.Client != nil {
		return s.Client
	}
	return defaultClient
}

func (s *S3) Name() string {
	return "the bucket " + s.Bucket + " at " + s.Endpoint.Host
}

// objectURL is where key is, the bucket in the path or in the host
func (s *S3) objectURL(key string) *url.URL {
	u := *s.Endpoint
	path := "/" + s.Prefix + key
	if s.PathStyle {
		path = "/" + s.Bucket + path
	} else {
		u.Host = s.Bucket + "." + u.Host
	}
	u.Path = path
	u.RawPath = encodePath(path)
	u.RawQuery = ""
	return &u
}

func (s *S3) bucketURL() *url.URL {
	u := *s.Endpoint
	if s.PathStyle {
		u.Path = "/" + s.Bucket + "/"
	} else {
		u.Host = s.Bucket + "." + u.Host
		u.Path = "/"
	}
	u.RawPath = encodePath(u.Path)
	return &u
}

const emptyHash = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"

func (s *S3) Put(ctx context.Context, key string, r io.ReadSeeker, size int64) error {
	if !ValidKey(key) {
		return refused(key)
	}
	// the body's hash is signed with it, so it is read twice: once for the
	// hash and once to send. Every caller hands over a file or bytes in
	// memory, never a stream that cannot be read again
	if _, err := r.Seek(0, io.SeekStart); err != nil {
		return err
	}
	sum := sha256.New()
	n, err := io.Copy(sum, io.LimitReader(r, size+1))
	if err != nil {
		return err
	}
	if n != size {
		return fmt.Errorf("storage: %d bytes were to be written, %d came", size, n)
	}
	if _, err := r.Seek(0, io.SeekStart); err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPut, s.objectURL(key).String(), io.NopCloser(io.LimitReader(r, size)))
	if err != nil {
		return err
	}
	req.ContentLength = size
	if size == 0 {
		req.Body = http.NoBody
	}
	req.Header.Set("Content-Type", "application/octet-stream")
	res, err := s.do(req, hex.EncodeToString(sum.Sum(nil)))
	if err != nil {
		return err
	}
	defer drain(res)
	if res.StatusCode != http.StatusOK {
		return s.failure("put", key, res)
	}
	return nil
}

func (s *S3) Open(ctx context.Context, key string) (Object, error) {
	if !ValidKey(key) {
		return nil, refused(key)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodHead, s.objectURL(key).String(), nil)
	if err != nil {
		return nil, err
	}
	res, err := s.do(req, emptyHash)
	if err != nil {
		return nil, err
	}
	drain(res)
	if res.StatusCode == http.StatusNotFound {
		return nil, ErrNotFound
	}
	if res.StatusCode != http.StatusOK {
		return nil, s.failure("head", key, res)
	}
	size, err := strconv.ParseInt(res.Header.Get("Content-Length"), 10, 64)
	if err != nil || size < 0 {
		return nil, fmt.Errorf("storage: head %s: no length in the answer", key)
	}
	mod, _ := http.ParseTime(res.Header.Get("Last-Modified"))
	return &s3Object{s: s, ctx: ctx, key: key, size: size, mod: mod}, nil
}

func (s *S3) Remove(ctx context.Context, key string) error {
	if !ValidKey(key) {
		return refused(key)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, s.objectURL(key).String(), nil)
	if err != nil {
		return err
	}
	res, err := s.do(req, emptyHash)
	if err != nil {
		return err
	}
	defer drain(res)
	// S3 answers 204 for a key that was never there too
	if res.StatusCode != http.StatusNoContent && res.StatusCode != http.StatusOK && res.StatusCode != http.StatusNotFound {
		return s.failure("delete", key, res)
	}
	return nil
}

// Check asks the bucket whether it is there and these keys may use it: at
// boot, so that a wrong setting is in the log at once and not at the first
// upload.
func (s *S3) Check(ctx context.Context) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodHead, s.bucketURL().String(), nil)
	if err != nil {
		return err
	}
	res, err := s.do(req, emptyHash)
	if err != nil {
		return err
	}
	drain(res)
	switch res.StatusCode {
	case http.StatusOK:
		return nil
	case http.StatusNotFound:
		return fmt.Errorf("storage: the bucket %s does not exist at %s", s.Bucket, s.Endpoint.Host)
	case http.StatusForbidden, http.StatusUnauthorized:
		return fmt.Errorf("storage: the bucket %s at %s refused these keys (%d)", s.Bucket, s.Endpoint.Host, res.StatusCode)
	default:
		return fmt.Errorf("storage: the bucket %s at %s answered %d", s.Bucket, s.Endpoint.Host, res.StatusCode)
	}
}

// Public says whether the bucket lists what it holds to somebody who
// signs nothing: a bucket piazza's files are in must not.
func (s *S3) Public(ctx context.Context) bool {
	u := s.bucketURL()
	u.RawQuery = "list-type=2&max-keys=1"
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return false
	}
	res, err := s.client().Do(req)
	if err != nil {
		return false
	}
	drain(res)
	return res.StatusCode == http.StatusOK
}

// do signs and sends
func (s *S3) do(req *http.Request, payloadHash string) (*http.Response, error) {
	now := time.Now
	if s.now != nil {
		now = s.now
	}
	s.sign(req, payloadHash, now())
	res, err := s.client().Do(req)
	if err != nil {
		// the url is the endpoint and a key: nothing secret, but the error
		// is said without the query, which carries nothing we need
		var ue *url.Error
		if errors.As(err, &ue) {
			return nil, fmt.Errorf("storage: %s %s: %w", strings.ToLower(req.Method), req.URL.Host, ue.Err)
		}
		return nil, err
	}
	return res, nil
}

var codeRe = regexp.MustCompile(`<Code>([A-Za-z0-9.]{1,64})</Code>`)

// failure is what went wrong, by S3's own code where it said one. Never the
// body as it came: it may echo the request
func (s *S3) failure(what, key string, res *http.Response) error {
	body, _ := io.ReadAll(io.LimitReader(res.Body, 4<<10))
	code := ""
	if m := codeRe.FindSubmatch(body); m != nil {
		code = " " + string(m[1])
	}
	return fmt.Errorf("storage: %s %s: the bucket answered %d%s", what, key, res.StatusCode, code)
}

func drain(res *http.Response) {
	io.Copy(io.Discard, io.LimitReader(res.Body, 64<<10))
	res.Body.Close()
}

// sign is AWS Signature Version 4, in the Authorization header: what the
// host, the time and the body's hash are, signed with a key derived from
// the secret for this day, region and service. The secret itself never
// leaves this process.
func (s *S3) sign(req *http.Request, payloadHash string, now time.Time) {
	stamp := now.UTC().Format("20060102T150405Z")
	day := stamp[:8]
	req.Header.Set("X-Amz-Date", stamp)
	req.Header.Set("X-Amz-Content-Sha256", payloadHash)
	host := req.URL.Host
	req.Host = host
	// a range is signed with the rest when there is one, as AWS's own
	// example signs it
	signedHeaders, headers := "host", "host:"+host+"\n"
	if r := req.Header.Get("Range"); r != "" {
		signedHeaders, headers = signedHeaders+";range", headers+"range:"+strings.TrimSpace(r)+"\n"
	}
	signedHeaders += ";x-amz-content-sha256;x-amz-date"
	headers += "x-amz-content-sha256:" + payloadHash + "\n" + "x-amz-date:" + stamp + "\n"
	canonical := strings.Join([]string{
		req.Method,
		encodePath(req.URL.Path),
		canonicalQuery(req.URL.Query()),
		headers,
		signedHeaders,
		payloadHash,
	}, "\n")
	scope := day + "/" + s.Region + "/s3/aws4_request"
	digest := sha256.Sum256([]byte(canonical))
	toSign := "AWS4-HMAC-SHA256\n" + stamp + "\n" + scope + "\n" + hex.EncodeToString(digest[:])
	key := mac([]byte("AWS4"+s.SecretKey), day)
	key = mac(key, s.Region)
	key = mac(key, "s3")
	key = mac(key, "aws4_request")
	req.Header.Set("Authorization", "AWS4-HMAC-SHA256 Credential="+s.AccessKey+"/"+scope+
		", SignedHeaders="+signedHeaders+", Signature="+hex.EncodeToString(mac(key, toSign)))
}

func mac(key []byte, data string) []byte {
	h := hmac.New(sha256.New, key)
	h.Write([]byte(data))
	return h.Sum(nil)
}

// encodePath is a path as S3 signs it: every byte but the unreserved ones
// and the slashes percent-encoded, once
func encodePath(path string) string {
	var b strings.Builder
	for i := 0; i < len(path); i++ {
		c := path[i]
		if c == '/' || unreserved(c) {
			b.WriteByte(c)
		} else {
			fmt.Fprintf(&b, "%%%02X", c)
		}
	}
	return b.String()
}

func encodeQueryPart(s string) string {
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		c := s[i]
		if unreserved(c) {
			b.WriteByte(c)
		} else {
			fmt.Fprintf(&b, "%%%02X", c)
		}
	}
	return b.String()
}

func unreserved(c byte) bool {
	return 'A' <= c && c <= 'Z' || 'a' <= c && c <= 'z' || '0' <= c && c <= '9' || c == '-' || c == '_' || c == '.' || c == '~'
}

func canonicalQuery(q url.Values) string {
	parts := make([]string, 0, len(q))
	for k, vs := range q {
		for _, v := range vs {
			parts = append(parts, encodeQueryPart(k)+"="+encodeQueryPart(v))
		}
	}
	sort.Strings(parts)
	return strings.Join(parts, "&")
}

// s3Object reads a file with a GET from where the reader is, and seeking
// elsewhere begins another: a video that is skipped through asks for the
// bytes it needs, and not the whole file again
type s3Object struct {
	s    *S3
	ctx  context.Context
	key  string
	size int64
	mod  time.Time
	off  int64
	body io.ReadCloser
}

func (o *s3Object) Size() int64        { return o.size }
func (o *s3Object) ModTime() time.Time { return o.mod }

func (o *s3Object) Read(p []byte) (int, error) {
	if o.off >= o.size {
		return 0, io.EOF
	}
	if o.body == nil {
		req, err := http.NewRequestWithContext(o.ctx, http.MethodGet, o.s.objectURL(o.key).String(), nil)
		if err != nil {
			return 0, err
		}
		if o.off > 0 {
			req.Header.Set("Range", "bytes="+strconv.FormatInt(o.off, 10)+"-")
		}
		res, err := o.s.do(req, emptyHash)
		if err != nil {
			return 0, err
		}
		want := http.StatusOK
		if o.off > 0 {
			want = http.StatusPartialContent
		}
		if res.StatusCode != want {
			err := o.s.failure("get", o.key, res)
			res.Body.Close()
			return 0, err
		}
		o.body = res.Body
	}
	n, err := o.body.Read(p)
	o.off += int64(n)
	if err == io.EOF && o.off < o.size {
		err = io.ErrUnexpectedEOF
	}
	return n, err
}

func (o *s3Object) Seek(offset int64, whence int) (int64, error) {
	var at int64
	switch whence {
	case io.SeekStart:
		at = offset
	case io.SeekCurrent:
		at = o.off + offset
	case io.SeekEnd:
		at = o.size + offset
	default:
		return 0, errors.New("storage: seek: whence")
	}
	if at < 0 {
		return 0, errors.New("storage: seek before the start")
	}
	if at != o.off && o.body != nil {
		o.body.Close()
		o.body = nil
	}
	o.off = at
	return at, nil
}

func (o *s3Object) Close() error {
	if o.body != nil {
		err := o.body.Close()
		o.body = nil
		return err
	}
	return nil
}
