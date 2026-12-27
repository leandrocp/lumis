var request = HttpRequest.newBuilder(URI.create("https://api.example.com/orders"))
        .header("Content-Type", "application/json")
        .POST(BodyPublishers.ofString("{\"sku\": \"A-100\", \"quantity\": 2}"))
        .build();
var response = HttpClient.newHttpClient().send(request, BodyHandlers.ofString());
System.out.println(response.statusCode());
