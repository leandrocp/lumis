package com.example.help;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Repository;

@Repository
public class SampleRepository {
    public List<CodeSample> findAll() {
        return List.of(
                new CodeSample("Create an order", "java", read("CreateOrder.java")),
                new CodeSample("Create an order with curl", "bash", read("create-order.sh")),
                new CodeSample("The response", "json", read("order.json")));
    }

    private static String read(String name) {
        try {
            return new ClassPathResource("samples/" + name)
                    .getContentAsString(StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
