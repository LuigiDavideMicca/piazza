package storage

import (
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"strings"
)

// Settings is what the environment says about where the files go.
type Settings struct {
	// "disk" (or empty) or "s3"
	Kind string
	// the directory, for disk
	Dir string
	// the bucket, for s3
	Endpoint  string
	Bucket    string
	Region    string
	Prefix    string
	AccessKey string
	SecretKey string
	PathStyle bool
}

var (
	bucketRe = regexp.MustCompile(`^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$`)
	prefixRe = regexp.MustCompile(`^[A-Za-z0-9._/-]{0,200}$`)
)

// New is the store the settings describe. Settings that are incomplete or
// malformed are an error naming each thing wrong, and the boot is refused:
// a bucket half set up must not quietly fall back to the disk, nor the
// other way round.
func New(s Settings) (Store, error) {
	switch strings.ToLower(strings.TrimSpace(s.Kind)) {
	case "", "disk":
		if strings.TrimSpace(s.Dir) == "" {
			return nil, errors.New("UPLOAD_DIR: a directory is needed for STORAGE=disk")
		}
		return Disk{Dir: s.Dir}, nil
	case "s3":
		return newS3(s)
	default:
		return nil, fmt.Errorf(`STORAGE: expected "disk" or "s3", got %q`, s.Kind)
	}
}

func newS3(s Settings) (*S3, error) {
	var missing []string
	for _, f := range []struct{ name, value string }{
		{"S3_ENDPOINT", s.Endpoint}, {"S3_BUCKET", s.Bucket},
		{"S3_ACCESS_KEY_ID", s.AccessKey}, {"S3_SECRET_ACCESS_KEY", s.SecretKey},
	} {
		if strings.TrimSpace(f.value) == "" {
			missing = append(missing, f.name)
		}
	}
	if len(missing) > 0 {
		return nil, fmt.Errorf("STORAGE=s3 needs %s set", strings.Join(missing, ", "))
	}
	endpoint, err := url.Parse(strings.TrimRight(strings.TrimSpace(s.Endpoint), "/"))
	if err != nil || (endpoint.Scheme != "https" && endpoint.Scheme != "http") || endpoint.Host == "" ||
		endpoint.User != nil || endpoint.Path != "" || endpoint.RawQuery != "" || endpoint.Fragment != "" {
		return nil, errors.New("S3_ENDPOINT: expected the service's address with its scheme and nothing after the host, https://s3.example.com, without the bucket")
	}
	bucket := strings.TrimSpace(s.Bucket)
	if !bucketRe.MatchString(bucket) || strings.Contains(bucket, "..") {
		return nil, fmt.Errorf("S3_BUCKET: %q is not a bucket name: 3 to 63 lower-case letters, digits, dots and dashes", bucket)
	}
	region := strings.TrimSpace(s.Region)
	if region == "" {
		region = "us-east-1"
	}
	prefix := strings.Trim(strings.TrimSpace(s.Prefix), "/")
	if !prefixRe.MatchString(prefix) || strings.Contains(prefix, "..") || strings.Contains(prefix, "//") {
		return nil, errors.New("S3_PREFIX: letters, digits, dots, dashes, underscores and slashes only, up to 200")
	}
	if prefix != "" {
		prefix += "/"
	}
	// the bucket in the host name needs a name that is one
	if !s.PathStyle && strings.Contains(bucket, ".") && endpoint.Scheme == "https" {
		return nil, errors.New("S3_BUCKET: a name with dots does not fit a certificate as part of the host: set S3_PATH_STYLE=true")
	}
	return &S3{
		Endpoint: endpoint, Bucket: bucket, Region: region, Prefix: prefix,
		AccessKey: strings.TrimSpace(s.AccessKey), SecretKey: s.SecretKey, PathStyle: s.PathStyle,
	}, nil
}
