package generation

import "testing"

func TestImageStyleBrandingPreservesSavedSelection(t *testing.T) {
	for _, recipe := range imageStyles {
		source := recipe.SourceName
		if source == "OpenMera" {
			source = "OpenGenCanvas"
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
