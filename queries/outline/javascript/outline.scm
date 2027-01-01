; inherits: ecma

(field_definition
  property: (_) @name
  value: [
    (arrow_function)
    (function_expression
      !name)
    (generator_function
      !name)
    (parenthesized_expression
      [
        (arrow_function)
        (function_expression
          !name)
        (generator_function
          !name)
      ])
  ]) @definition.method

(field_definition
  property: (_) @name
  value: (class
    !name)) @definition.class
