module photosync

go 1.24

require (
	golang.org/x/sys v0.0.0
	rsc.io/qr v0.0.0
)

replace (
	golang.org/x/sys => ./third_party/sys
	rsc.io/qr => ./third_party/qr
)
