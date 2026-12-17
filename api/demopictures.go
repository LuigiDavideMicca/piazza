package api

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"math"
	"math/rand/v2"
)

// The demo's pictures, drawn here rather than shipped: a face for each of
// its people, two emoji, and the four pictures its people sent. Shapes and
// colours only - no words, no photographs of anybody - and the same every
// night, so the demo looks the same each morning.

func encodePNG(img image.Image) []byte {
	var b bytes.Buffer
	if err := png.Encode(&b, img); err != nil {
		panic(err) // an image in memory always encodes
	}
	return b.Bytes()
}

func rgb(c [3]uint8) color.RGBA { return color.RGBA{c[0], c[1], c[2], 255} }

func mix(a, b color.RGBA, t float64) color.RGBA {
	t = math.Max(0, math.Min(1, t))
	return color.RGBA{
		uint8(float64(a.R)*(1-t) + float64(b.R)*t),
		uint8(float64(a.G)*(1-t) + float64(b.G)*t),
		uint8(float64(a.B)*(1-t) + float64(b.B)*t),
		255,
	}
}

func shade(c color.RGBA, f float64) color.RGBA {
	if f < 1 {
		return mix(c, color.RGBA{0, 0, 0, 255}, 1-f)
	}
	return mix(c, color.RGBA{255, 255, 255, 255}, f-1)
}

// paint fills every pixel for which at says so
func paint(img *image.RGBA, at func(x, y int) (color.RGBA, bool)) {
	b := img.Bounds()
	for y := b.Min.Y; y < b.Max.Y; y++ {
		for x := b.Min.X; x < b.Max.X; x++ {
			if c, ok := at(x, y); ok {
				img.SetRGBA(x, y, c)
			}
		}
	}
}

func inEllipse(x, y int, cx, cy, rx, ry float64) bool {
	dx, dy := (float64(x)-cx)/rx, (float64(y)-cy)/ry
	return dx*dx+dy*dy <= 1
}

// drawFace is a portrait without a person: a head and shoulders in a
// darker tone of the colour behind them
func drawFace(c [3]uint8, n int) []byte {
	const side = 160
	img := image.NewRGBA(image.Rect(0, 0, side, side))
	back := rgb(c)
	figure := shade(back, 0.62)
	light := shade(back, 1.18)
	paint(img, func(x, y int) (color.RGBA, bool) {
		// a soft light from the top left
		return mix(light, back, float64(x+y)/float64(2*side)), true
	})
	// a little difference between the seven: the head a bit higher or wider
	hx := 80 + float64(n%3-1)*3
	paint(img, func(x, y int) (color.RGBA, bool) {
		if inEllipse(x, y, hx, 66, 27+float64(n%2)*2, 31) || (y > 104 && inEllipse(x, y, 80, 150, 54, 46)) {
			return figure, true
		}
		return color.RGBA{}, false
	})
	return encodePNG(img)
}

// drawPot is :pot:, a vase
func drawPot() []byte {
	img := image.NewRGBA(image.Rect(0, 0, 64, 64))
	body, rim := color.RGBA{0xb5, 0x6a, 0x3c, 255}, color.RGBA{0x8a, 0x4a, 0x26, 255}
	paint(img, func(x, y int) (color.RGBA, bool) {
		fx, fy := float64(x), float64(y)
		switch {
		case y >= 8 && y < 13 && x >= 22 && x < 42:
			return rim, true
		case y >= 13 && y < 22 && math.Abs(fx-31.5) < 7:
			return body, true
		case y >= 22 && y < 58 && math.Abs(fx-31.5) < 7+16*math.Sin(math.Pi*(fy-22)/38):
			return mix(shade(body, 1.15), body, (fx-12)/40), true
		}
		return color.RGBA{}, false
	})
	return encodePNG(img)
}

// drawFlame is :kiln:, a flame
func drawFlame() []byte {
	img := image.NewRGBA(image.Rect(0, 0, 64, 64))
	outer, inner := color.RGBA{0xf0, 0x6a, 0x1e, 255}, color.RGBA{0xff, 0xc8, 0x3a, 255}
	paint(img, func(x, y int) (color.RGBA, bool) {
		fx, fy := float64(x)-32, float64(y)
		// a drop with its point up: round at the bottom, narrowing above
		width := func(scale, top float64) float64 {
			if fy < top || fy > 58 {
				return -1
			}
			t := (fy - top) / (58 - top)
			return scale * math.Sin(math.Pi*math.Pow(t, 0.75)) * (0.35 + 0.65*t)
		}
		if math.Abs(fx) < width(12, 22) {
			return inner, true
		}
		if math.Abs(fx) < width(22, 4) {
			return outer, true
		}
		return color.RGBA{}, false
	})
	return encodePNG(img)
}

// drawGlazeTests is twelve test tiles on a bench, each a glaze
func drawGlazeTests() ([]byte, int, int) {
	const w, h = 960, 640
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	bench := color.RGBA{0xe9, 0xe1, 0xd3, 255}
	r := rand.New(rand.NewPCG(7, 11))
	paint(img, func(x, y int) (color.RGBA, bool) {
		return shade(bench, 0.97+0.05*float64(y)/h), true
	})
	glazes := []color.RGBA{
		{0x7f, 0xa8, 0x8f, 255}, {0x5a, 0x34, 0x1e, 255}, {0xa9, 0xc8, 0xb4, 255}, {0x24, 0x4c, 0x8c, 255},
		{0xd8, 0xcc, 0xb4, 255}, {0xf2, 0xef, 0xe6, 255}, {0x9c, 0x4a, 0x24, 255}, {0x8e, 0xa5, 0x7c, 255},
		{0xd9, 0x9a, 0x3a, 255}, {0x5d, 0x66, 0x70, 255}, {0x6e, 0x3a, 0x5c, 255}, {0x3e, 0x8a, 0x86, 255},
	}
	const tile, gap, left, top = 190, 34, 54, 58
	for i, glaze := range glazes {
		x0, y0 := left+(i%4)*(tile+gap), top+(i/4)*(tile+gap)
		// a shadow, then the tile, darker where the glaze pooled at the bottom
		paint(img, func(x, y int) (color.RGBA, bool) {
			if x >= x0+6 && x < x0+tile+6 && y >= y0+8 && y < y0+tile+8 {
				return shade(bench, 0.84), true
			}
			return color.RGBA{}, false
		})
		paint(img, func(x, y int) (color.RGBA, bool) {
			if x < x0 || x >= x0+tile || y < y0 || y >= y0+tile {
				return color.RGBA{}, false
			}
			t := float64(y-y0) / tile
			return shade(glaze, 1.1-0.25*t), true
		})
		// speckles, as iron in the clay shows through
		for k := 0; k < 140; k++ {
			x, y := x0+r.IntN(tile), y0+r.IntN(tile)
			img.SetRGBA(x, y, shade(glaze, 0.55))
			img.SetRGBA(x+1, y, shade(glaze, 0.6))
		}
	}
	return encodePNG(img), w, h
}

// drawMugs is three mugs on a shelf
func drawMugs() ([]byte, int, int) {
	const w, h = 960, 640
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	wall, shelf := color.RGBA{0xf3, 0xe3, 0xcf, 255}, color.RGBA{0xb8, 0x8b, 0x5e, 255}
	paint(img, func(x, y int) (color.RGBA, bool) {
		if y > 470 {
			return shade(shelf, 1-0.2*float64(y-470)/170), true
		}
		return mix(shade(wall, 1.06), wall, float64(y)/470), true
	})
	mugs := []color.RGBA{{0xe6, 0xdc, 0xc8, 255}, {0x8e, 0xa5, 0x7c, 255}, {0x5d, 0x66, 0x70, 255}}
	r := rand.New(rand.NewPCG(3, 5))
	for i, glaze := range mugs {
		cx := 200 + float64(i)*280
		x0, x1, y0, y1 := cx-90, cx+90, 250.0, 470.0
		// the shadow on the shelf
		paint(img, func(x, y int) (color.RGBA, bool) {
			if inEllipse(x, y, cx+20, 478, 120, 16) {
				return shade(shelf, 0.7), true
			}
			return color.RGBA{}, false
		})
		// the handle: a ring on the right
		paint(img, func(x, y int) (color.RGBA, bool) {
			outer := inEllipse(x, y, x1+8, 350, 52, 62)
			inner := inEllipse(x, y, x1+8, 350, 30, 40)
			if outer && !inner && float64(x) > x1-10 {
				return shade(glaze, 0.85), true
			}
			return color.RGBA{}, false
		})
		paint(img, func(x, y int) (color.RGBA, bool) {
			fx, fy := float64(x), float64(y)
			if fx < x0 || fx >= x1 || fy < y0 || fy >= y1 {
				return color.RGBA{}, false
			}
			// rounder at the foot
			if fy > y1-24 && !inEllipse(x, y, cx, y1-24, 90, 24) {
				return color.RGBA{}, false
			}
			light := 1.12 - 0.3*math.Abs(fx-(cx-30))/120
			return shade(glaze, light), true
		})
		// the rim
		paint(img, func(x, y int) (color.RGBA, bool) {
			if inEllipse(x, y, cx, y0, 90, 14) {
				if inEllipse(x, y, cx, y0+2, 82, 10) {
					return shade(glaze, 0.55), true
				}
				return shade(glaze, 1.15), true
			}
			return color.RGBA{}, false
		})
		if i == 0 {
			for k := 0; k < 400; k++ {
				x, y := int(x0)+r.IntN(180), int(y0)+16+r.IntN(190)
				img.SetRGBA(x, y, color.RGBA{0x6b, 0x55, 0x44, 255})
			}
		}
	}
	return encodePNG(img), w, h
}

// drawSales is a week of sales as bars, with no words
func drawSales() ([]byte, int, int) {
	const w, h = 960, 540
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	paint(img, func(x, y int) (color.RGBA, bool) { return color.RGBA{0xfb, 0xfa, 0xf7, 255}, true })
	grid, axis, bar := color.RGBA{0xe4, 0xe0, 0xd8, 255}, color.RGBA{0x9a, 0x94, 0x8a, 255}, color.RGBA{0x3e, 0x8a, 0x86, 255}
	const left, right, top, bottom = 80, 900, 50, 470
	for g := 0; g <= 5; g++ {
		y := bottom - g*(bottom-top)/5
		for x := left; x < right; x++ {
			img.SetRGBA(x, y, grid)
		}
	}
	for y := top; y <= bottom; y++ {
		img.SetRGBA(left, y, axis)
		img.SetRGBA(left+1, y, axis)
	}
	for x := left; x < right; x++ {
		img.SetRGBA(x, bottom, axis)
		img.SetRGBA(x, bottom+1, axis)
	}
	week := []float64{0.32, 0.41, 0.38, 0.55, 0.62, 0.86, 0.74}
	slot := float64(right-left) / float64(len(week))
	for i, v := range week {
		x0 := left + int(float64(i)*slot+slot*0.2)
		x1 := left + int(float64(i)*slot+slot*0.8)
		y0 := bottom - int(v*float64(bottom-top))
		color := bar
		if i == 5 {
			color = color2(0xd9, 0x9a, 0x3a)
		}
		for y := y0; y < bottom; y++ {
			for x := x0; x < x1; x++ {
				img.SetRGBA(x, y, shade(color, 1.08-0.12*float64(y-y0)/float64(bottom-y0+1)))
			}
		}
	}
	return encodePNG(img), w, h
}

func color2(r, g, b uint8) color.RGBA { return color.RGBA{r, g, b, 255} }

// drawSunset is the sky over the roofs
func drawSunset() ([]byte, int, int) {
	const w, h = 960, 640
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	high, low := color.RGBA{0x3b, 0x2f, 0x63, 255}, color.RGBA{0xf6, 0x9a, 0x4c, 255}
	paint(img, func(x, y int) (color.RGBA, bool) {
		return mix(high, low, math.Pow(float64(y)/h, 0.8)), true
	})
	paint(img, func(x, y int) (color.RGBA, bool) {
		if inEllipse(x, y, 620, 430, 70, 70) {
			return color.RGBA{0xff, 0xd8, 0x8a, 255}, true
		}
		return color.RGBA{}, false
	})
	roofs := color.RGBA{0x22, 0x1c, 0x30, 255}
	paint(img, func(x, y int) (color.RGBA, bool) {
		// a line of roofs: gables and a chimney or two
		fx := float64(x)
		line := 500 - 40*math.Abs(math.Mod(fx, 160)-80)/80 - 10*math.Sin(fx/37)
		if int(fx)%300 > 230 && int(fx)%300 < 250 {
			line -= 40
		}
		if float64(y) > line {
			return roofs, true
		}
		return color.RGBA{}, false
	})
	return encodePNG(img), w, h
}
