package canvas

func imageRecipeOK(n Node) bool {
	r := n.Data.ImageRecipe
	if r == nil {
		return true
	}
	if n.Type != "image" || r.Style != nil || !r.Valid() {
		return false
	}
	// A completed decomposition retains its source recipe alongside the editable layers.
	if n.Data.LayerComposition != nil && r.ID != "layers" {
		return false
	}
	switch r.ID {
	case "erase", "repaint":
		return n.Data.Repaint != nil && n.Data.ImageOperation == nil
	case "expand", "cutout", "layers", "layer-redraw":
		return n.Data.ImageOperation != nil && n.Data.ImageOperation.Kind == r.ID && n.Data.Repaint == nil
	default:
		return n.Data.ImageOperation == nil && n.Data.Repaint == nil
	}
}
