from urllib.request import urlopen

with urlopen("https://api.example.com/v1/status") as response:
    print(response.status)
