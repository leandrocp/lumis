; inherits: ecma

(field_definition
  property: (_) @name
  value: [
    (arrow_function)
    (function_expression)
    (generator_function)
    (parenthesized_expression
      [
        (arrow_function)
        (function_expression)
        (generator_function)
      ])
  ]) @definition.method

(field_definition
  property: (_) @name
  value: [
    (class)
    (parenthesized_expression
      (class))
  ]) @definition.class

(field_definition
  value: [
    (_
      name: (_) @ignore)
    (parenthesized_expression
      (_
        name: (_) @ignore))
  ])
