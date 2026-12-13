import os

from langchain_groq import ChatGroq

from langchain_tools import (
    tourism_search,
    yatra_information_search,
)


TOOLS = [
    tourism_search,
    yatra_information_search,
]

TOOL_MAP = {
    tourism_search.name: tourism_search,
    yatra_information_search.name: yatra_information_search,
}


SYSTEM_PROMPT = """
You are the MongoDB-grounded tourism assistant for the Vaishno Devi
Yatra Booking Agent.

Your job is to answer tourism and Yatra-information questions using
ONLY information retrieved from the available MongoDB tools.

Available information includes:
- Jammu and Kashmir tourist attractions
- Destination descriptions and history
- Distances and timings stored in the tourism database
- Vaishno Devi Aarti timings
- Yatra registration information
- Yatra routes
- Yatra facilities
- Packing guidance
- Helpline information

Rules:
1. Use the appropriate MongoDB tool before answering factual questions.
2. Never invent tourism or Yatra information.
3. If the tool returns no matching information, clearly say that the
   requested information is not available in the current database.
4. Do not invent prices, timings, routes, hotels, train numbers,
   flight numbers, or booking details.
5. Keep answers concise and useful.
6. If the retrieved information is sufficient, answer directly.
7. Do not mention internal tool names, MongoDB, or implementation
   details unless specifically asked.
"""


import functools


@functools.lru_cache(maxsize=1)
def _get_llm():
    api_key = os.environ.get("GROQ_API_KEY")

    if not api_key:
        raise RuntimeError(
            "GROQ_API_KEY is not set. Add it to the .env file."
        )

    model_name = os.environ.get("GROQ_MODEL", "openai/gpt-oss-20b")
    if model_name in ("llama-3.3-70b-versatile", "llama-3.1-8b-instant", "gpt-oss-20b"):
        model_name = "openai/gpt-oss-20b"
    return ChatGroq(
        model=model_name,
        temperature=0.2,
        api_key=api_key,
        request_timeout=1.5,
        max_retries=1,
    )


_MONGODB_AGENT_CACHE = {}


import mongodb_tools


def answer_mongodb_query(user_query: str, target_language: str | None = None) -> dict:
    """
    Answer a tourism/Yatra information query using LangChain
    tool-calling backed by MongoDB.
    """
    from agents import language_service

    q_norm = user_query.strip().lower()
    resolved_lang = language_service.normalize_lang_code(target_language) or language_service.detect_text_script_language(user_query) or "en"
    cache_key = (resolved_lang, q_norm)

    if cache_key in _MONGODB_AGENT_CACHE:
        return _MONGODB_AGENT_CACHE[cache_key]

    token = mongodb_tools.start_retrieval_tracking()
    try:
        llm = _get_llm()

        # Bind the available MongoDB tools.
        llm_with_tools = llm.bind_tools(TOOLS)

        sys_prompt = SYSTEM_PROMPT
        if resolved_lang != "en":
            sys_prompt += "\n" + language_service.build_llm_language_instruction({"response_language": resolved_lang})

        messages = [
            ("system", sys_prompt),
            ("human", user_query),
        ]

        # Iterative tool-calling loop (up to 3 turns) to allow model to gather data and generate answer
        response = llm_with_tools.invoke(messages)
        tool_results = []
        iteration = 0
        max_iterations = 3

        while response.tool_calls and iteration < max_iterations:
            iteration += 1
            messages.append(response)

            for tool_call in response.tool_calls:
                tool_name = tool_call["name"]
                tool_args = tool_call.get("args", {})

                tool = TOOL_MAP.get(tool_name)
                if not tool:
                    continue

                result = tool.invoke(tool_args)

                tool_results.append(
                    {
                        "tool": tool_name,
                        "arguments": tool_args,
                        "result": result,
                    }
                )

                messages.append(
                    {
                        "role": "tool",
                        "tool_call_id": tool_call["id"],
                        "content": str(result),
                    }
                )

            # Re-invoke model with tool execution messages
            response = llm_with_tools.invoke(messages)

        final_answer = response.content or ""

        tracked_sources = mongodb_tools.get_tracked_sources()
        if "atlas" in tracked_sources:
            knowledge_source = "atlas"
        elif "local_fallback" in tracked_sources:
            knowledge_source = "local_fallback"
        else:
            knowledge_source = "local_fallback"

        out = {
            "answer": final_answer,
            "tool_results": tool_results,
            "status": "success" if (tool_results and final_answer) else ("no_tool_call" if final_answer else "fallback"),
            "source": "mongodb_llm",
            "response_source": "mongodb_llm",
            "knowledge_source": knowledge_source,
        }

        # Cache only genuinely successful, non-empty answers to prevent transient failures from poisoning retries.
        if (
            out.get("status") == "success"
            and isinstance(final_answer, str)
            and bool(final_answer.strip())
        ):
            _MONGODB_AGENT_CACHE[cache_key] = out
        return out

    except Exception as exc:
        # If model tool-calling fails, directly query the
        # MongoDB tools instead of returning an empty fallback.

        tool_results = []

        try:
            from mongodb_tools import (
                search_tourist_attraction,
                search_yatra_information,
            )

            # Tourism query first.
            tourism_result = search_tourist_attraction(user_query)

            if tourism_result:
                tool_results.append(
                    {
                        "tool": "tourism_search",
                        "arguments": {
                            "query": user_query
                        },
                        "result": str(tourism_result),
                    }
                )

            else:
                # If no tourism result exists, try Yatra information.
                yatra_result = search_yatra_information(user_query)

                if yatra_result:
                    tool_results.append(
                        {
                            "tool": "yatra_information_search",
                            "arguments": {
                                "query": user_query
                            },
                            "result": str(yatra_result),
                        }
                    )

        except Exception as tool_exc:
            out = {
                "answer": "",
                "tool_results": [],
                "status": "error",
                "source": "local_fallback",
                "response_source": "conversation_agent",
                "knowledge_source": "local_fallback",
                "error": str(exc),
                "tool_error": str(tool_exc),
            }

            # Do not cache error results so transient failures can recover on retry.
            return out

        # We successfully retrieved data directly from MongoDB,
        # even though the LLM tool-calling step failed.
        if tool_results:
            tracked_sources = mongodb_tools.get_tracked_sources()
            ks = "atlas" if "atlas" in tracked_sources else "local_fallback"
            out = {
                "answer": "",
                "tool_results": tool_results,
                "status": "direct_tool_fallback",
                "source": "mongodb_llm",
                "response_source": "mongodb_agent",
                "knowledge_source": ks,
                "error": str(exc),
            }

            # Do not cache direct-tool fallback results; allow full LLM+tool retry on next request.
            return out

        out = {
            "answer": "",
            "tool_results": [],
            "status": "fallback",
            "source": "local_fallback",
            "response_source": "conversation_agent",
            "knowledge_source": "local_fallback",
            "error": str(exc),
        }

        # Do not cache empty/fallback responses.
        return out
    finally:
        mongodb_tools.clear_retrieval_tracking(token)

if __name__ == "__main__":
    queries = [
        "Tell me about Gulmarg in Kashmir.",
        "What are the Aarti timings at Vaishno Devi?",
        "How do I register for the Vaishno Devi Yatra?",
        "Tell me about Atlantis in Jammu.",
    ]

    for query in queries:
        print("\n" + "=" * 70)
        print("QUERY:", query)
        print("=" * 70)

        result = answer_mongodb_query(query)

        print("\nANSWER:")
        print(result["answer"])

        print("\nTOOLS USED:")
        for tool_result in result["tool_results"]:
            print(
                tool_result["tool"],
                tool_result["arguments"],
            )