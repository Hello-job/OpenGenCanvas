package metering

import (
	"errors"
	"go/ast"
	"go/parser"
	"go/token"
	"math/big"
	"regexp"
	"strings"
)

var ErrExpression = errors.New("invalid metering expression or unavailable usage")
var decimal = regexp.MustCompile(`^(0|[1-9][0-9]{0,17})(\.[0-9]{1,18})?$`)
var alphabet = regexp.MustCompile(`^[a-z_0-9.,()+*/ \t-]+$`)

type Facts map[string]string

// Walk only arithmetic nodes. No evaluation of Go code, objects or arbitrary functions.
func evaluate(source string, values Facts, read map[string]bool) (*big.Rat, error) {
	if len(source) > 512 || !alphabet.MatchString(source) ||
		strings.Contains(source, "/*") || strings.Contains(source, "//") {
		return nil, ErrExpression
	}
	tree, err := parser.ParseExpr(source)
	if err != nil {
		return nil, ErrExpression
	}
	v := evaluator{values: values, read: read}
	return v.visit(tree, 0)
}

type evaluator struct {
	values Facts
	read   map[string]bool
	nodes  int
}

func (v *evaluator) visit(e ast.Expr, depth int) (*big.Rat, error) {
	v.nodes++
	if depth > 20 || v.nodes > 96 {
		return nil, ErrExpression
	}
	next := func(child ast.Expr) (*big.Rat, error) { return v.visit(child, depth+1) }
	switch n := e.(type) {
	case *ast.BasicLit:
		return parseNumber(n.Value)
	case *ast.Ident:
		v.read[n.Name] = true
		return parseNumber(v.values[n.Name])
	case *ast.ParenExpr:
		return next(n.X)
	case *ast.BinaryExpr:
		return binaryValue(n, next)
	case *ast.CallExpr:
		return functionValue(n, next)
	default:
		return nil, ErrExpression
	}
}

func parseNumber(number string) (*big.Rat, error) {
	if !decimal.MatchString(number) {
		return nil, ErrExpression
	}
	v, ok := new(big.Rat).SetString(number)
	if !ok {
		return nil, ErrExpression
	}
	return v, nil
}

func binaryValue(n *ast.BinaryExpr, next func(ast.Expr) (*big.Rat, error)) (*big.Rat, error) {
	a, err := next(n.X)
	if err != nil {
		return nil, err
	}
	b, err := next(n.Y)
	if err != nil {
		return nil, err
	}
	switch n.Op {
	case token.ADD:
		return a.Add(a, b), nil
	case token.SUB:
		return a.Sub(a, b), nil
	case token.MUL:
		return a.Mul(a, b), nil
	case token.QUO:
		if b.Sign() != 0 {
			return a.Quo(a, b), nil
		}
	}
	return nil, ErrExpression

}

func functionValue(n *ast.CallExpr, next func(ast.Expr) (*big.Rat, error)) (*big.Rat, error) {
	fn, ok := n.Fun.(*ast.Ident)
	if !ok || n.Ellipsis.IsValid() || len(n.Args) < 1 || len(n.Args) > 2 {
		return nil, ErrExpression
	}
	a, err := next(n.Args[0])
	if err != nil {
		return nil, err
	}
	if len(n.Args) == 2 && (fn.Name == "min" || fn.Name == "max") {
		b, err := next(n.Args[1])
		if err != nil {
			return nil, err
		}
		if (a.Cmp(b) < 0) == (fn.Name == "min") {
			return a, nil
		}
		return b, nil
	}
	if len(n.Args) == 1 && (fn.Name == "floor" || fn.Name == "ceil") {
		q := new(big.Int).Div(a.Num(), a.Denom())
		if fn.Name == "ceil" && !a.IsInt() {
			q.Add(q, big.NewInt(1))
		}
		return a.SetInt(q), nil
	}
	return nil, ErrExpression
}
