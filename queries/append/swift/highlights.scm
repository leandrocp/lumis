; tree-sitter-swift 0.7.6 parses a modifier word used as a name, as in `let weak = 1`, as a
; simple_identifier that holds the keyword token, and the upstream keyword list then colors the name
; as a keyword. Give the token the color its simple_identifier has upstream.
(simple_identifier
  _ @variable)

(function_declaration
  (simple_identifier
    _ @function.method))

(protocol_function_declaration
  name: (simple_identifier
    _ @function.method))

(parameter
  external_name: (simple_identifier
    _ @variable.parameter))

(parameter
  name: (simple_identifier
    _ @variable.parameter))

(inheritance_constraint
  (identifier
    (simple_identifier
      _ @variable.parameter)))

(equality_constraint
  (identifier
    (simple_identifier
      _ @variable.parameter)))

(class_body
  (property_declaration
    (pattern
      (simple_identifier
        _ @variable.member))))

(protocol_property_declaration
  (pattern
    (simple_identifier
      _ @variable.member)))

(navigation_expression
  (navigation_suffix
    (simple_identifier
      _ @variable.member)))

(value_argument
  name: (value_argument_label
    (simple_identifier
      _ @variable.member)))

(call_expression
  (simple_identifier
    _ @function.call))

(call_expression
  (navigation_expression
    (navigation_suffix
      (simple_identifier
        _ @function.call))))

(call_expression
  (prefix_expression
    (simple_identifier
      _ @function.call)))
