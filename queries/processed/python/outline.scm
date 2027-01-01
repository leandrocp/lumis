; This file is auto-generated. Do not edit.
; A function in a class body is a method. These come first, because a pattern
; below also finds it and covers the same source.
(class_definition
  body: (block
    [
      (function_definition
        name: (_) @name)
      (decorated_definition
        definition: (function_definition
          name: (_) @name))
    ] @definition.method))

[
  (function_definition
    name: (_) @name)
  (decorated_definition
    definition: (function_definition
      name: (_) @name))
] @definition.function

[
  (class_definition
    name: (_) @name)
  (decorated_definition
    definition: (class_definition
      name: (_) @name))
] @definition.class

(type_alias_statement
  left: (type
    [
      (identifier) @name
      (generic_type
        (identifier) @name)
    ])) @definition.type

; Variables of the module. Those in a class are its fields.
(module
  (assignment
    left: (identifier) @name
    right: [
      (lambda)
      (parenthesized_expression
        (lambda))
    ]) @definition.function)

(module
  (assignment
    left: (identifier) @name) @definition.variable)

; What stands on the lines above a definition and is about it.
(comment) @doc