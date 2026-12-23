package canvas

// Geometric limits bound both the prepared reference and the final composition.
func ImageOperationOK(op *ImageOperation) bool {
	if op == nil || !validID(op.SourceAssetID) {
		return false
	}
	if op.Kind == "layers" {
		if op.Frame != nil || len(op.Selections) > 16 {
			return false
		}
		for _, b := range op.Selections {
			if len(b) != 4 || b[0] < 0 || b[1] < 0 || b[2] > 1000 || b[3] > 1000 || b[0] >= b[2] || b[1] >= b[3] {
				return false
			}
		}
		return true
	}
	if len(op.Selections) > 0 {
		return false
	}
	if op.Kind == "cutout" || op.Kind == "layer-redraw" {
		return op.Frame == nil
	}
	f := op.Frame
	return op.Kind == "expand" && f != nil && f.Width >= 32 && f.Height >= 32 && f.Width <= 4096 && f.Height <= 4096 && f.Width*f.Height <= 4194304 && f.X >= 0 && f.Y >= 0 && f.X < f.Width && f.Y < f.Height
}

func imageOperationExecution(node Node, result ExecutionInput, nodes map[string]Node, edges map[string]Edge) (ExecutionInput, error) {
	op := node.Data.ImageOperation
	count := 0
	for _, edge := range edges {
		if edge.Target != node.ID || edge.TargetPort == "source-media" {
			continue
		}
		source := nodes[edge.Source]
		if source.Type != "image" || source.Data.LayerComposition != nil || source.Data.AssetID != op.SourceAssetID {
			return result, ErrConflict
		}
		count++
	}
	if count != 1 {
		return result, ErrInvalid
	}
	result.Prompt = result.ImageRecipe.Mark(node.Data.Prompt)
	result.InputAssetIDs = []string{op.SourceAssetID}
	value := *op
	result.ImageOperation = &value
	return result, nil
}
