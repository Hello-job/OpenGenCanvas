package imagetools

import (
	_ "embed"
	"fmt"
	"math"
	"strconv"
	"strings"
)

//go:embed processing.json
var processingBytes []byte
var processing = load[map[string]map[string]string](processingBytes)

func keyForYaw(n float64) int {
	a := math.Abs(n)
	switch {
	case a == 0:
		return 0
	case a <= 15:
		a = 5
	case a <= 35:
		a = 16
	case a <= 60:
		a = 55
	case a < 90:
		a = 75
	default:
		a = 90
	}
	return int(math.Copysign(a, n))
}
func angleText(yaw, pitch, forward float64, wide string) string {
	ay := processing["yaw"][strconv.Itoa(keyForYaw(yaw))]
	sign := 0
	if pitch > 0 {
		sign = 1
	} else if pitch < 0 {
		sign = -1
	}
	ap := processing["pitch"][strconv.Itoa(sign)]
	angle := func(n float64) string {
		if n == 0 {
			return "0"
		}
		return fmt.Sprintf("%+.0f", n)
	}
	movement := processing["forward"]["zero"]
	if forward > 0 {
		movement = strings.ReplaceAll(
			processing["forward"]["move"],
			"{steps}",
			fmt.Sprintf("%.0f", math.Round(forward*10)),
		)
	}
	return strings.Join(
		[]string{
			processing["angle"]["header"],
			strings.ReplaceAll(ay, "{angle}", angle(yaw)),
			strings.ReplaceAll(ap, "{angle}", angle(pitch)),
			movement,
			processing["lens"][wide],
			processing["angle"]["tail"],
		},
		"\n",
	)
}
func direction(key string) string {
	labels := map[string]string{
		"top":    "above the subject",
		"bottom": "below the subject",
		"front":  "on the camera-facing side of the subject",
		"back":   "behind the subject",
		"left":   "camera-left",
		"right":  "camera-right",
	}
	axes := strings.Split(strings.TrimSuffix(key, "_45"), "_")
	for i, w := range axes {
		axes[i] = labels[w]
	}
	text := strings.Join(axes, ", ")
	if strings.HasSuffix(key, "_45") {
		text += ", at approximately 45 degrees"
	}
	return text
}
func lightText(power, temp float64, angle, rimAngle string, rim bool) string {
	light := processing["light"]
	dir := direction(angle)
	if angle == "front" {
		dir = light["frontDir"]
	}
	parts := []string{light["header"], "Place the key light " + dir + ".", light["orientation"]}
	if power > 0 && strings.Contains(angle, "front") {
		parts = append(parts, light["frontal"])
	}
	level := 80
	switch {
	case power == 0:
		level = 0
	case power <= 25:
		level = 20
	case power <= 60:
		level = 50
	}
	brightness := processing["brightness"][strconv.Itoa(level)]
	if power > 0 {
		ev := fmt.Sprintf("%.2f", math.Log2(power/50))
		if power > 50 {
			ev = "+" + ev
		}
		brightness = strings.NewReplacer("{ev}", ev, "{ratio}", fmt.Sprintf("%.2f", power/50)).Replace(brightness)
	}
	var tone string
	for _, v := range []int{3200, 4500, 6000, 7500, 10000} {
		if temp <= float64(v) {
			tone = processing["temperature"][strconv.Itoa(v)]
			break
		}
	}
	edge := light["noRim"]
	if rim {
		edge = light["rim"]
		if power == 0 {
			edge = light["unlitRim"]
		}
		edge = strings.ReplaceAll(edge, "{direction}", direction(rimAngle))
	}
	return strings.Join(
		append(
			parts,
			brightness,
			fmt.Sprintf("Use a color temperature of approximately %.0fK, producing %s.", temp, tone),
			edge,
			light["tail"],
		),
		"\n",
	)
}
