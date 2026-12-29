package generation

import (
	"testing"

	"opengencanvas.local/server/internal/legacy"
)

func TestImageStylePriorRevision(t *testing.T) {
	const previous = "8b3746d95fe8786f4c0b72895edf801da874dafda8c581ea230c66356bf12e00"
	_, err := toolStyleInput(ImageToolInput{
		Prompt: "Portrait", Style: &ImageStyleSelection{ID: "natural-photo", Revision: previous},
	}, "")
	if err != nil {
		t.Fatal(err)
	}
	saved := publicStyle(ImageStyle{SourceName: legacy.ProductName, Revision: previous})
	if saved.SourceName != "OpenGenCanvas" || saved.Revision != previous {
		t.Fatal("unexpected historical attribution or revision")
	}
}

func TestImageStyleBrandingPreservesSavedSelection(t *testing.T) {
	for _, recipe := range imageStyles {
		source := recipe.SourceName
		if recipe.License == "Project" && source != "OpenGenCanvas" {
			t.Fatalf("incorrect project attribution for %s", recipe.ID)
		}
		style := publicStyle(recipe)
		if style.SourceName != source || style.Revision != recipe.Revision {
			t.Fatalf("unexpected catalog entry for %s: source %q, revision %q",
				recipe.ID, style.SourceName, style.Revision,
			)
		}
		input, err := toolStyleInput(ImageToolInput{
			Prompt: "Portrait", Style: &ImageStyleSelection{ID: style.ID, Revision: style.Revision},
		}, "")
		if err != nil {
			t.Fatal(err)
		}
		task := Task{ImageStyleJSON: input.toolStyleJSON}
		if err := readTaskImageSnapshots(&task); err != nil {
			t.Fatal(err)
		}
		if task.Style.SourceName != source || task.Style.Revision != style.Revision {
			t.Fatalf("stored %s style differs from catalog entry", style.ID)
		}
	}
}
